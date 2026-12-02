import express, { Router } from "express";
import crypto from "crypto";
import Razorpay from "razorpay";
import { z } from "zod";
import { Contribution, WebhookEvent, Assistance, Project, Notification } from "../models/index.js";
import { requireAuth, requireRole, requireVerified, validate, audit } from "../middleware/auth.js";

export const webhookRouter = Router();   // mounted BEFORE express.json() so the raw body is available
const hasRealRazorpay = () => Boolean(
  process.env.RAZORPAY_KEY_ID &&
  process.env.RAZORPAY_KEY_SECRET &&
  !process.env.RAZORPAY_KEY_ID.includes("xxx") &&
  process.env.RAZORPAY_KEY_SECRET !== "xxx"
);
const rz = () => new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });

async function applyContributionSuccess(c, paymentId) {
  if (!c || c.paymentStatus === "SUCCEEDED") return c;
  c.paymentStatus = "SUCCEEDED";
  c.providerPaymentId = paymentId;
  await c.save();
  if (c.targetType === "project") {
    const p = await Project.findByIdAndUpdate(c.targetId, { $inc: { fundedMinor: c.amountMinor } }, { new: true });
    if (p?.teamLeadId) {
      await Notification.create({ recipientId: p.teamLeadId, type: "contribution", message: `Your project "${p.title}" received a new contribution!` });
    }
  }
  if (c.targetType === "assistance") {
    const a = await Assistance.findByIdAndUpdate(c.targetId, { $inc: { fundedMinor: c.amountMinor } }, { new: true });
    if (a) {
      a.status = a.fundedMinor >= a.requestedAmountMinor ? "FULLY_FUNDED" : "PARTIALLY_FUNDED";
      await a.save();
      await Notification.create({ recipientId: a.studentId, type: "contribution", message: `Your fee assistance request received a contribution and is now ${a.status.replace(/_/g, " ").toLowerCase()}.` });
    }
  }
  return c;
}

webhookRouter.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const sig = req.headers["x-razorpay-signature"];
  const expected = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET || "").update(req.body).digest("hex");
  if (!sig || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return res.status(400).end();
  const ev = JSON.parse(req.body); const eventId = req.headers["x-razorpay-event-id"] || ev.id;
  try { await WebhookEvent.create({ providerEventId: eventId, eventType: ev.event, signatureVerified: true, processedAt: new Date() }); }
  catch (e) { if (e.code === 11000) return res.json({ duplicate: true }); throw e; }   // idempotent: duplicates ignored
  if (ev.event === "payment.captured") {
    const p = ev.payload.payment.entity;
    const c = await Contribution.findOne({ providerOrderId: p.order_id });
    await applyContributionSuccess(c, p.id);
  }
  if (ev.event === "payment.failed") await Contribution.findOneAndUpdate({ providerOrderId: ev.payload.payment.entity.order_id }, { paymentStatus: "FAILED" });
  res.json({ ok: true });
});

const r = Router(); r.use(requireAuth);
r.post("/order", requireRole("alumni", "admin"), requireVerified, validate(z.object({ targetType: z.enum(["assistance", "project"]), targetId: z.string().length(24), amountMinor: z.number().int().min(10000, "Minimum contribution is ₹100") })),
  async (req, res) => {
    const { targetType, targetId, amountMinor } = req.body;
    const target = targetType === "project" ? await Project.findOne({ _id: targetId, approvalStatus: "PUBLISHED" }) : await Assistance.findOne({ _id: targetId, status: { $in: ["PUBLISHED", "PARTIALLY_FUNDED"] } });
    if (!target) return res.status(404).json({ error: "Target not open for contributions" });

    if (!hasRealRazorpay()) {
      const orderId = `sandbox_order_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await Contribution.create({ contributorId: req.user._id, targetType, targetId, amountMinor, providerOrderId: orderId });
      return res.json({ orderId, amount: amountMinor, sandbox: true });
    }

    const order = await rz().orders.create({ amount: amountMinor, currency: "INR", receipt: `c_${Date.now()}` });
    await Contribution.create({ contributorId: req.user._id, targetType, targetId, amountMinor, providerOrderId: order.id });
    res.json({ orderId: order.id, amount: order.amount, key: process.env.RAZORPAY_KEY_ID, sandbox: false });
  });

r.post("/sandbox-confirm", requireRole("alumni", "admin"), requireVerified, validate(z.object({ orderId: z.string().min(5) })),
  async (req, res) => {
    if (hasRealRazorpay() && process.env.NODE_ENV === "production") {
      return res.status(403).json({ error: "Sandbox confirmation disabled when live Razorpay is configured" });
    }
    const c = await Contribution.findOne({ providerOrderId: req.body.orderId, contributorId: req.user._id });
    if (!c) return res.status(404).json({ error: "Order not found" });
    await applyContributionSuccess(c, `sandbox_pay_${Date.now()}`);
    await audit(req.user._id, "contribution.sandbox_confirm", "Contribution", c._id, { targetType: c.targetType, amountMinor: c.amountMinor });
    res.json({ ok: true, contribution: c });
  });

r.get("/mine", async (req, res) => res.json(await Contribution.find({ contributorId: req.user._id }).sort("-createdAt")));
export default r;
