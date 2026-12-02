import { Router } from "express";
import { z } from "zod";
import { User, Mentorship, Event, Evaluation, Notification } from "../models/index.js";
import { requireAuth, requireRole, requireVerified, validate, audit } from "../middleware/auth.js";

const r = Router();
r.use(requireAuth);

// Alumni directory — returns real verified alumni from MongoDB
r.get("/directory", async (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const alumni = await User.find({ role: "alumni", verificationStatus: "verified", accountStatus: "active" })
    .select("name email role profile createdAt")
    .sort("-createdAt");
  if (!q) return res.json(alumni);
  const filtered = alumni.filter((u) => {
    const p = u.profile || {};
    const hay = [u.name, p.department, p.employer, p.jobTitle, p.batch, ...(p.skills || []), ...(p.expertise || [])]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
  res.json(filtered);
});

// Mentorship
r.get("/mentorship", async (req, res) => {
  const filter = ["faculty", "admin"].includes(req.user.role)
    ? {}
    : req.user.role === "alumni"
      ? { $or: [{ mentorId: req.user._id }, { mentorId: null }] }
      : { studentId: req.user._id };
  const items = await Mentorship.find(filter)
    .populate("studentId", "name profile")
    .populate("mentorId", "name profile")
    .sort("-createdAt");
  res.json(items);
});

r.post("/mentorship", requireRole("student"), requireVerified, validate(z.object({
  mentorId: z.string().length(24).optional(),
  topic: z.string().trim().min(2, "Select a mentorship topic"),
  goal: z.string().trim().min(10, "Describe your goal in at least 10 characters"),
})), async (req, res) => {
  const m = await Mentorship.create({ ...req.body, studentId: req.user._id });
  if (req.body.mentorId) {
    await Notification.create({
      recipientId: req.body.mentorId,
      type: "mentorship",
      message: `${req.user.name} requested mentorship on ${req.body.topic}.`,
    });
  }
  await audit(req.user._id, "mentorship.request", "Mentorship", m._id);
  res.status(201).json(m);
});

r.patch("/mentorship/:id", requireRole("alumni", "faculty", "admin"), requireVerified, validate(z.object({
  status: z.enum(["ACCEPTED", "DECLINED", "COMPLETED"]),
  note: z.string().trim().optional(),
})), async (req, res) => {
  const m = await Mentorship.findById(req.params.id);
  if (!m) return res.status(404).json({ error: "Mentorship request not found" });
  if (req.user.role === "alumni" && m.mentorId && String(m.mentorId) !== String(req.user._id)) {
    return res.status(403).json({ error: "Not assigned to you" });
  }
  if (!m.mentorId && req.user.role === "alumni") m.mentorId = req.user._id;
  m.status = req.body.status;
  if (req.body.note !== undefined) m.note = req.body.note;
  await m.save();
  await Notification.create({
    recipientId: m.studentId,
    type: "mentorship",
    message: `Your mentorship request (${m.topic}) was ${m.status.toLowerCase()}.`,
  });
  await audit(req.user._id, `mentorship.${m.status.toLowerCase()}`, "Mentorship", m._id);
  res.json(m);
});

// Events
r.get("/events", async (req, res) => {
  const filter = ["faculty", "admin"].includes(req.user.role)
    ? {}
    : { $or: [{ status: "PUBLISHED" }, { organizerId: req.user._id }] };
  const events = await Event.find(filter).populate("organizerId", "name role").sort("eventDate");
  res.json(events);
});

r.post("/events", requireVerified, validate(z.object({
  title: z.string().trim().min(3, "Event title must be at least 3 characters"),
  description: z.string().trim().min(10, "Description must be at least 10 characters"),
  venue: z.string().trim().min(2, "Venue is required"),
  eventDate: z.coerce.date(),
  timeLabel: z.string().trim().optional(),
  capacity: z.coerce.number().int().positive().default(100),
})), async (req, res) => {
  const status = ["faculty", "admin"].includes(req.user.role) ? "PUBLISHED" : "PENDING";
  const ev = await Event.create({ ...req.body, organizerId: req.user._id, status });
  await audit(req.user._id, "event.create", "Event", ev._id, { status });
  res.status(201).json(ev);
});

r.patch("/events/:id/status", requireRole("faculty", "admin"), validate(z.object({
  status: z.enum(["PUBLISHED", "CANCELLED"]),
})), async (req, res) => {
  const ev = await Event.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
  if (!ev) return res.status(404).json({ error: "Event not found" });
  if (ev.organizerId) {
    await Notification.create({
      recipientId: ev.organizerId,
      type: "event",
      message: `Event "${ev.title}" status updated to ${ev.status.toLowerCase()}.`,
    });
  }
  await audit(req.user._id, "event.status", "Event", ev._id, req.body);
  res.json(ev);
});

r.post("/events/:id/rsvp", requireVerified, async (req, res) => {
  const ev = await Event.findById(req.params.id);
  if (!ev || ev.status !== "PUBLISHED") return res.status(404).json({ error: "Event not open for registration" });
  const exists = ev.attendees.some((id) => String(id) === String(req.user._id));
  if (exists) {
    ev.attendees = ev.attendees.filter((id) => String(id) !== String(req.user._id));
  } else {
    if (ev.attendees.length >= ev.capacity) return res.status(409).json({ error: "Event capacity reached" });
    ev.attendees.push(req.user._id);
  }
  await ev.save();
  res.json({ registered: !exists, attendeeCount: ev.attendees.length });
});

// External Evaluators
r.get("/evaluators", async (_req, res) => {
  const panels = await Evaluation.find().populate("evaluators", "name profile").populate("requesterId", "name").sort("panelDate");
  res.json(panels);
});

r.post("/evaluators", requireRole("faculty", "admin", "student"), requireVerified, validate(z.object({
  projectTitle: z.string().trim().min(3, "Project or event title is required"),
  department: z.string().trim().min(2, "Department is required"),
  domain: z.string().trim().min(2, "Domain is required"),
  panelDate: z.coerce.date(),
  slotsNeeded: z.coerce.number().int().min(1).max(10).default(2),
})), async (req, res) => {
  const panel = await Evaluation.create({ ...req.body, requesterId: req.user._id });
  await audit(req.user._id, "evaluation.create", "Evaluation", panel._id);
  res.status(201).json(panel);
});

r.post("/evaluators/:id/join", requireRole("alumni", "faculty", "admin"), requireVerified, async (req, res) => {
  const panel = await Evaluation.findById(req.params.id);
  if (!panel) return res.status(404).json({ error: "Evaluation panel not found" });
  if (panel.evaluators.some((id) => String(id) === String(req.user._id))) {
    return res.status(409).json({ error: "You already joined this panel" });
  }
  panel.evaluators.push(req.user._id);
  if (panel.evaluators.length >= panel.slotsNeeded) panel.status = "CONFIRMED";
  await panel.save();
  await audit(req.user._id, "evaluation.join", "Evaluation", panel._id);
  res.json(panel);
});

export default r;
