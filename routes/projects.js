import { Router } from "express";
import { z } from "zod";
import { Project, Notification } from "../models/index.js";
import { requireAuth, requireRole, requireVerified, validate, audit } from "../middleware/auth.js";

const r = Router(); r.use(requireAuth);
r.post("/", requireRole("student"), requireVerified, validate(z.object({
  title: z.string().trim().min(4, "Title must be at least 4 characters"),
  category: z.string().trim().optional(),
  teamLabel: z.string().trim().optional(),
  abstract: z.string().trim().min(20, "Abstract must be at least 20 characters"),
  budgetMinor: z.number().int().positive("Budget must be greater than 0"),
  deadline: z.coerce.date().optional(),
  milestones: z.array(z.object({ title: z.string().trim().min(2) })).min(1, "Add at least one milestone"),
})),
  async (req, res) => {
    const p = await Project.create({ ...req.body, teamLeadId: req.user._id, teamLabel: req.body.teamLabel || req.user.name });
    await audit(req.user._id, "project.submit", "Project", p._id);
    res.status(201).json(p);
  });

r.get("/", async (_req, res) => res.json(await Project.find({ approvalStatus: "PUBLISHED" }).populate("teamLeadId", "name profile").sort("-createdAt")));
r.get("/mine", requireRole("student"), async (req, res) => res.json(await Project.find({ teamLeadId: req.user._id }).sort("-createdAt")));
r.get("/queue", requireRole("faculty", "admin"), async (_req, res) =>
  res.json(await Project.find({ approvalStatus: { $in: ["SUBMITTED", "APPROVED"] } }).populate("teamLeadId", "name email profile").sort("createdAt")));

r.patch("/:id/approval", requireRole("faculty", "admin"), validate(z.object({ approvalStatus: z.enum(["APPROVED", "REJECTED", "PUBLISHED"]) })), async (req, res) => {
  const p = await Project.findByIdAndUpdate(req.params.id, req.body, { new: true });
  if (!p) return res.status(404).json({ error: "Project not found" });
  await Notification.create({ recipientId: p.teamLeadId, type: "project", message: `Project "${p.title}" status updated to ${p.approvalStatus.toLowerCase()}.` });
  await audit(req.user._id, "project.approval", "Project", p._id, req.body); res.json(p);
});
r.patch("/:id/milestones/:idx", requireRole("faculty", "admin"), async (req, res) => {
  const p = await Project.findById(req.params.id);
  const idx = Number(req.params.idx);
  if (!p || Number.isNaN(idx) || !p.milestones[idx]) return res.status(404).json({ error: "Milestone not found" });
  p.milestones[idx].done = true; p.milestones[idx].evidence = req.body.evidence || "Verified";
  await p.save();
  await audit(req.user._id, "project.milestone", "Project", p._id, { idx });
  res.json(p);
});
export default r;
