import { Router } from "express";
import { z } from "zod";
import { User, Internship, Notification, AuditLog, Assistance, Project, Contribution, Mentorship, Event, Evaluation } from "../models/index.js";
import { requireAuth, requireRole, requireVerified, validate, audit } from "../middleware/auth.js";

const r = Router(); r.use(requireAuth);
// Internships
r.post("/internships", requireRole("alumni", "faculty", "admin"), requireVerified, validate(z.object({
  title: z.string().trim().min(3, "Role title must be at least 3 characters"),
  company: z.string().trim().min(2, "Company name is required").optional(),
  description: z.string().trim().min(10, "Description must be at least 10 characters"),
  skills: z.array(z.string().trim()).default([]),
  location: z.string().trim().min(2, "Location is required"),
  mode: z.string().trim().optional(),
  stipend: z.string().trim().optional(),
  deadline: z.coerce.date(),
})),
  async (req, res) => {
    const status = ["faculty", "admin"].includes(req.user.role) ? "PUBLISHED" : "PENDING";
    const i = await Internship.create({
      ...req.body,
      company: req.body.company || req.user.profile?.employer || "Partner Organization",
      publisherId: req.user._id,
      status,
    });
    await audit(req.user._id, "internship.create", "Internship", i._id, { status });
    res.status(201).json(i);
  });

r.get("/internships", async (_q, res) => res.json(await Internship.find({ status: "PUBLISHED" }).populate("publisherId", "name profile").select("-applications").sort("-createdAt")));
r.get("/internships/mine", requireRole("alumni", "faculty", "admin"), async (req, res) =>
  res.json(await Internship.find({ publisherId: req.user._id }).populate("applications.studentId", "name email profile").sort("-createdAt")));
r.get("/internships/queue", requireRole("faculty", "admin"), async (_req, res) =>
  res.json(await Internship.find({ status: "PENDING" }).populate("publisherId", "name email profile").sort("createdAt")));

r.patch("/internships/:id/publish", requireRole("faculty", "admin"), async (req, res) => {
  const i = await Internship.findByIdAndUpdate(req.params.id, { status: "PUBLISHED" }, { new: true });
  if (!i) return res.status(404).json({ error: "Internship not found" });
  await Notification.create({ recipientId: i.publisherId, type: "internship", message: `Your internship "${i.title}" has been published.` });
  await audit(req.user._id, "internship.publish", "Internship", i._id);
  res.json(i);
});

r.patch("/internships/:id/reject", requireRole("faculty", "admin"), async (req, res) => {
  const i = await Internship.findByIdAndUpdate(req.params.id, { status: "REJECTED" }, { new: true });
  if (!i) return res.status(404).json({ error: "Internship not found" });
  await audit(req.user._id, "internship.reject", "Internship", i._id);
  res.json(i);
});

r.post("/internships/:id/applications", requireRole("student"), requireVerified, async (req, res) => {
  const i = await Internship.findById(req.params.id);
  if (!i || i.status !== "PUBLISHED") return res.status(404).json({ error: "Internship not open" });
  if (i.applications.some((a) => String(a.studentId) === String(req.user._id))) return res.status(409).json({ error: "Already applied" });
  i.applications.push({ studentId: req.user._id, resumeRef: req.body?.resumeRef || "", note: req.body?.note || "" });
  await i.save();
  await Notification.create({ recipientId: i.publisherId, type: "internship", message: `${req.user.name} applied for ${i.title}` });
  res.status(201).json({ ok: true });
});

// Notifications
r.get("/notifications", async (req, res) => res.json(await Notification.find({ recipientId: req.user._id }).sort("-createdAt").limit(50)));
r.patch("/notifications/:id/read", async (req, res) => res.json(await Notification.findOneAndUpdate({ _id: req.params.id, recipientId: req.user._id }, { readAt: new Date() }, { new: true })));

// Live overview metrics (authenticated)
r.get("/overview", async (_req, res) => {
  const [
    verifiedAlumni,
    verifiedUsers,
    totalUsers,
    pendingUsers,
    assistanceTotal,
    assistanceQueue,
    publishedProjects,
    pendingProjects,
    publishedInternships,
    pendingInternships,
    publishedEvents,
    pendingEvents,
    mentorshipsTotal,
    evaluationsOpen,
    evaluationsTotal,
    raisedAgg,
    assistanceRaisedAgg,
    projectRaisedAgg,
  ] = await Promise.all([
    User.countDocuments({ role: "alumni", verificationStatus: "verified" }),
    User.countDocuments({ verificationStatus: "verified" }),
    User.countDocuments(),
    User.countDocuments({ verificationStatus: "pending" }),
    Assistance.countDocuments(),
    Assistance.countDocuments({ status: { $in: ["SUBMITTED", "UNDER_REVIEW", "NEEDS_INFORMATION", "VERIFIED", "APPROVED"] } }),
    Project.countDocuments({ approvalStatus: "PUBLISHED" }),
    Project.countDocuments({ approvalStatus: { $in: ["SUBMITTED", "APPROVED"] } }),
    Internship.countDocuments({ status: "PUBLISHED" }),
    Internship.countDocuments({ status: "PENDING" }),
    Event.countDocuments({ status: "PUBLISHED" }),
    Event.countDocuments({ status: "PENDING" }),
    Mentorship.countDocuments(),
    Evaluation.countDocuments({ status: "OPEN" }),
    Evaluation.countDocuments(),
    Contribution.aggregate([{ $match: { paymentStatus: "SUCCEEDED" } }, { $group: { _id: null, total: { $sum: "$amountMinor" }, count: { $sum: 1 } } }]),
    Contribution.aggregate([{ $match: { paymentStatus: "SUCCEEDED", targetType: "assistance" } }, { $group: { _id: null, total: { $sum: "$amountMinor" } } }]),
    Contribution.aggregate([{ $match: { paymentStatus: "SUCCEEDED", targetType: "project" } }, { $group: { _id: null, total: { $sum: "$amountMinor" } } }]),
  ]);

  res.json({
    verifiedAlumni,
    verifiedUsers,
    totalUsers,
    pendingUsers,
    assistanceTotal,
    assistanceQueue,
    publishedProjects,
    pendingProjects,
    publishedInternships,
    pendingInternships,
    publishedEvents,
    pendingEvents,
    mentorshipsTotal,
    evaluationsOpen,
    evaluationsTotal,
    raisedMinor: raisedAgg[0]?.total || 0,
    contributionCount: raisedAgg[0]?.count || 0,
    assistanceRaisedMinor: assistanceRaisedAgg[0]?.total || 0,
    projectRaisedMinor: projectRaisedAgg[0]?.total || 0,
  });
});

// Admin & Faculty
r.get("/admin/verification-queue", requireRole("faculty", "admin"), async (_q, res) =>
  res.json(await User.find({ verificationStatus: "pending" }).sort("-createdAt")));
r.get("/admin/users", requireRole("faculty", "admin"), async (_q, res) =>
  res.json(await User.find().sort("-createdAt").limit(200)));

r.post("/admin/verification/:id/:decision", requireRole("faculty", "admin"), async (req, res) => {
  if (!["approve", "reject"].includes(req.params.decision)) return res.status(400).json({ error: "Invalid decision" });
  const status = req.params.decision === "approve" ? "verified" : "rejected";
  const u = await User.findByIdAndUpdate(req.params.id, { verificationStatus: status }, { new: true });
  if (!u) return res.status(404).json({ error: "User not found" });
  await Notification.create({
    recipientId: u._id,
    type: "account",
    message: status === "verified" ? "Your account has been verified by the institution." : "Your verification request was declined. Please contact the alumni office.",
  });
  await audit(req.user._id, `verification.${status}`, "User", u._id);
  res.json(u);
});

r.get("/admin/analytics", requireRole("faculty", "admin"), async (_q, res) => {
  const [users, requests, projects, raised] = await Promise.all([
    User.countDocuments({ verificationStatus: "verified" }),
    Assistance.countDocuments(),
    Project.countDocuments({ approvalStatus: "PUBLISHED" }),
    Contribution.aggregate([{ $match: { paymentStatus: "SUCCEEDED" } }, { $group: { _id: null, total: { $sum: "$amountMinor" } } }]),
  ]);
  res.json({ verifiedUsers: users, requests, publishedProjects: projects, raisedMinor: raised[0]?.total || 0 });
});

r.get("/admin/audit-logs", requireRole("faculty", "admin"), async (_q, res) =>
  res.json(await AuditLog.find().populate("actorId", "name email role").sort("-createdAt").limit(100)));
export default r;
