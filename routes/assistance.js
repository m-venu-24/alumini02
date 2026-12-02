import { Router } from "express";
import { z } from "zod";
import { Assistance, Notification } from "../models/index.js";
import { requireAuth, requireRole, requireVerified, validate, audit } from "../middleware/auth.js";

const r = Router(); r.use(requireAuth);
const REVIEW = ["UNDER_REVIEW", "NEEDS_INFORMATION", "VERIFIED", "REJECTED", "APPROVED", "PUBLISHED"];

r.post("/", requireRole("student"), requireVerified, validate(z.object({
  need: z.string().trim().min(3).optional(),
  reason: z.string().trim().min(20, "Please describe your need in at least 20 characters"),
  requestedAmountMinor: z.number().int().positive("Requested amount must be greater than 0"),
  documentRefs: z.array(z.string()).default([]),
})),
  async (req, res) => {
    const a = await Assistance.create({ ...req.body, studentId: req.user._id, history: [{ status: "SUBMITTED", by: req.user._id }] });
    await audit(req.user._id, "assistance.submit", "Assistance", a._id); res.status(201).json(a);
  });

r.get("/mine", requireRole("student"), async (req, res) => res.json(await Assistance.find({ studentId: req.user._id }).sort("-createdAt")));
r.get("/published", requireRole("alumni", "faculty", "admin"), async (_q, res) =>   // public view hides documents/personal details
  res.json(await Assistance.find({ status: { $in: ["PUBLISHED", "PARTIALLY_FUNDED", "FULLY_FUNDED"] } }).select("need reason requestedAmountMinor fundedMinor currency status createdAt").sort("-createdAt")));
r.get("/queue", requireRole("faculty", "admin"), async (_req, res) =>
  res.json(await Assistance.find({ status: { $in: ["SUBMITTED", "UNDER_REVIEW", "NEEDS_INFORMATION", "VERIFIED", "APPROVED"] } }).populate("studentId", "name email profile").sort("createdAt")));

r.get("/:id", async (req, res) => {          // record-level ownership check
  const a = await Assistance.findById(req.params.id); if (!a) return res.status(404).json({ error: "Not found" });
  const allowed = String(a.studentId) === String(req.user._id) || ["faculty", "admin"].includes(req.user.role);
  allowed ? res.json(a) : res.status(403).json({ error: "Not allowed" });
});

r.patch("/:id/review", requireRole("faculty", "admin"), validate(z.object({ status: z.enum(REVIEW), note: z.string().optional() })), async (req, res) => {
  const a = await Assistance.findById(req.params.id); if (!a) return res.status(404).json({ error: "Not found" });
  a.status = req.body.status; a.reviewerId = req.user._id; a.reviewNote = req.body.note;
  a.history.push({ status: a.status, by: req.user._id, note: req.body.note });
  await a.save();
  await Notification.create({ recipientId: a.studentId, type: "assistance", message: `Your fee assistance request is now ${a.status.replace(/_/g, " ").toLowerCase()}.` });
  await audit(req.user._id, "assistance.review", "Assistance", a._id, { status: a.status }); res.json(a);
});

// Allocation is confirmed by authorised staff only, separate from payment.
r.patch("/:id/allocation", requireRole("admin"), validate(z.object({ allocationStatus: z.enum(["PARTIAL", "CONFIRMED", "CLOSED"]) })), async (req, res) => {
  const a = await Assistance.findByIdAndUpdate(req.params.id, { allocationStatus: req.body.allocationStatus }, { new: true });
  if (!a) return res.status(404).json({ error: "Not found" });
  await audit(req.user._id, "assistance.allocation", "Assistance", a._id, req.body); res.json(a);
});
export default r;
