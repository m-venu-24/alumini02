import mongoose from "mongoose";
const { Schema, model } = mongoose;
const ref = (m) => ({ type: Schema.Types.ObjectId, ref: m });
const opts = { timestamps: true };

export const User = model("User", new Schema({
  name: { type: String, required: true, trim: true }, email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, select: false },
  role: { type: String, enum: ["student", "alumni", "faculty", "admin"], default: "student" },
  accountStatus: { type: String, enum: ["active", "suspended"], default: "active" },
  verificationStatus: { type: String, enum: ["pending", "verified", "rejected"], default: "pending" },
  dateOfBirth: { type: Date },
  profile: { department: String, year: Number, batch: String, skills: [String], interests: [String], employer: String, jobTitle: String, expertise: [String], bio: String },
}, opts));

export const Assistance = model("Assistance", new Schema({
  studentId: { ...ref("User"), index: true }, need: String, reason: String, requestedAmountMinor: Number, fundedMinor: { type: Number, default: 0 }, currency: { type: String, default: "INR" },
  documentRefs: [String], status: { type: String, default: "SUBMITTED", index: true },
  allocationStatus: { type: String, default: "NOT_STARTED" }, reviewerId: ref("User"), reviewNote: String,
  history: [{ status: String, by: ref("User"), note: String, at: { type: Date, default: Date.now } }],
}, opts));

export const Project = model("Project", new Schema({
  teamLeadId: ref("User"), title: String, category: { type: String, default: "Innovation" }, teamLabel: String, abstract: String, budgetMinor: Number, fundedMinor: { type: Number, default: 0 }, deadline: Date,
  milestones: [{ title: String, done: { type: Boolean, default: false }, evidence: String }],
  approvalStatus: { type: String, default: "SUBMITTED", index: true },
}, opts));

export const Contribution = model("Contribution", new Schema({
  contributorId: ref("User"), targetType: { type: String, enum: ["assistance", "project"] }, targetId: Schema.Types.ObjectId,
  amountMinor: Number, currency: { type: String, default: "INR" },
  paymentStatus: { type: String, default: "CREATED" }, reconStatus: { type: String, default: "RECONCILIATION_REQUIRED" },
  providerOrderId: { type: String, unique: true, sparse: true }, providerPaymentId: String,
}, opts));

export const WebhookEvent = model("WebhookEvent", new Schema({
  providerEventId: { type: String, unique: true }, eventType: String, signatureVerified: Boolean, processedAt: Date,
}, opts));

export const Internship = model("Internship", new Schema({
  publisherId: ref("User"), title: String, company: String, description: String, skills: [String], location: String, mode: String, stipend: String, deadline: Date,
  status: { type: String, default: "PENDING", index: true },
  applications: [{ studentId: ref("User"), resumeRef: String, note: String, status: { type: String, default: "APPLIED" }, appliedAt: { type: Date, default: Date.now } }],
}, opts));

export const Mentorship = model("Mentorship", new Schema({
  studentId: { ...ref("User"), required: true, index: true },
  mentorId: { ...ref("User"), index: true },
  topic: { type: String, required: true },
  goal: { type: String, required: true },
  status: { type: String, enum: ["PENDING", "ACCEPTED", "COMPLETED", "DECLINED"], default: "PENDING" },
  note: String,
}, opts));

export const Event = model("Event", new Schema({
  organizerId: ref("User"),
  title: { type: String, required: true },
  description: String,
  venue: String,
  eventDate: { type: Date, required: true },
  timeLabel: String,
  capacity: { type: Number, default: 100 },
  status: { type: String, enum: ["PENDING", "PUBLISHED", "CANCELLED"], default: "PENDING", index: true },
  attendees: [ref("User")],
}, opts));

export const Evaluation = model("Evaluation", new Schema({
  requesterId: ref("User"),
  projectTitle: { type: String, required: true },
  department: String,
  domain: String,
  panelDate: { type: Date, required: true },
  slotsNeeded: { type: Number, default: 2 },
  evaluators: [ref("User")],
  status: { type: String, enum: ["OPEN", "CONFIRMED", "COMPLETED"], default: "OPEN" },
}, opts));

export const Notification = model("Notification", new Schema({ recipientId: { ...ref("User"), index: true }, senderId: ref("User"), type: String, message: String, readAt: Date }, opts));
export const AuditLog = model("AuditLog", new Schema({ actorId: ref("User"), action: String, entityType: String, entityId: Schema.Types.ObjectId, metadata: Object }, opts));
