import { Router } from "express";
import { User, Notification } from "../models/index.js";
import { requireAuth } from "../middleware/auth.js";

const r = Router();

// Check if today is user's birthday
r.get("/check", requireAuth, async (req, res) => {
  const today = new Date();
  const user = req.user;
  
  if (!user.dateOfBirth) {
    return res.json({ isBirthday: false, message: "Date of birth not set" });
  }
  
  const dob = new Date(user.dateOfBirth);
  const isBirthday = (
    today.getDate() === dob.getDate() &&
    today.getMonth() === dob.getMonth()
  );
  
  if (isBirthday) {
    // Check if birthday wish already sent today
    const existingWish = await Notification.findOne({
      recipientId: user._id,
      type: "birthday",
      createdAt: {
        $gte: new Date(today.setHours(0, 0, 0, 0))
      }
    });
    
    if (!existingWish) {
      // Send birthday wish
      await Notification.create({
        recipientId: user._id,
        type: "birthday",
        message: `🎂 Happy Birthday, ${user.name}! Wishing you a wonderful day filled with joy and success! The Alumni Bridge family celebrates you!`
      });
      
      return res.json({ 
        isBirthday: true, 
        message: "Happy Birthday! A special wish has been sent to you.",
        newWish: true
      });
    }
    
    return res.json({ 
      isBirthday: true, 
      message: "Happy Birthday! We already sent your wish today.",
      newWish: false
    });
  }
  
  res.json({ isBirthday: false, message: "Today is not your birthday" });
});

// Get upcoming birthdays (for admin/dashboard)
r.get("/upcoming", requireAuth, async (req, res) => {
  const users = await User.find({
    dateOfBirth: { $exists: true },
    accountStatus: "active"
  }).select("name dateOfBirth role");
  
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const upcoming = users
    .map(user => {
      const dob = new Date(user.dateOfBirth);
      const nextBirthday = new Date(Date.UTC(today.getUTCFullYear(), dob.getUTCMonth(), dob.getUTCDate()));
      
      if (nextBirthday < today) {
        nextBirthday.setUTCFullYear(today.getUTCFullYear() + 1);
      }
      
      const daysUntil = Math.ceil((nextBirthday - today) / (1000 * 60 * 60 * 24));
      const publicUser = user.toObject();
      delete publicUser.dateOfBirth;
      
      return {
        ...publicUser,
        nextBirthday,
        daysUntil,
        isToday: daysUntil === 0
      };
    })
    .filter(b => b.daysUntil <= 30) // Next 30 days
    .sort((a, b) => a.daysUntil - b.daysUntil);
  
  res.json(upcoming);
});

// Send one birthday wish per sender and recipient each birthday day.
r.post("/:id/wish", requireAuth, async (req, res) => {
  if (String(req.params.id) === String(req.user._id)) {
    return res.status(400).json({ error: "You cannot send a birthday wish to yourself" });
  }

  const recipient = await User.findOne({
    _id: req.params.id,
    accountStatus: "active",
    dateOfBirth: { $exists: true },
  }).select("name dateOfBirth");
  if (!recipient) return res.status(404).json({ error: "Birthday member not found" });

  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dob = new Date(recipient.dateOfBirth);
  const thisYear = new Date(Date.UTC(today.getUTCFullYear(), dob.getUTCMonth(), dob.getUTCDate()));
  const nextBirthday = thisYear < today
    ? new Date(Date.UTC(today.getUTCFullYear() + 1, dob.getUTCMonth(), dob.getUTCDate()))
    : thisYear;
  const daysUntil = Math.round((nextBirthday - today) / 86400000);
  if (daysUntil > 30) return res.status(400).json({ error: "Birthday wishes can be sent during the 30 days before a birthday" });

  const sentToday = await Notification.findOne({
    recipientId: recipient._id,
    senderId: req.user._id,
    type: "birthday_wish",
    createdAt: { $gte: today },
  });
  if (sentToday) return res.status(409).json({ error: "You have already sent a wish today" });

  const wish = await Notification.create({
    recipientId: recipient._id,
    senderId: req.user._id,
    type: "birthday_wish",
    message: `🎂 ${req.user.name} sent you a birthday wish: Happy Birthday, ${recipient.name}! Wishing you a wonderful day filled with joy and success!`,
  });
  res.status(201).json({ ok: true, wishId: wish._id });
});

export default r;
