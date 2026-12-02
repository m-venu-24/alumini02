import jwt from "jsonwebtoken";
import { User, AuditLog } from "../models/index.js";

export const sign = (u) => jwt.sign({ id: u._id }, process.env.JWT_SECRET, { expiresIn: "7d" });

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const token = req.cookies?.token || bearerToken;
    if (!token) return res.status(401).json({ error: "Please sign in" });
    const { id } = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(id);
    if (!user || user.accountStatus !== "active") return res.status(401).json({ error: "Unauthorized" });
    req.user = user; next();
  } catch { res.status(401).json({ error: "Please sign in" }); }
}
export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: "Not allowed for your role" });
export const requireVerified = (req, res, next) =>
  req.user.verificationStatus === "verified" ? next() : res.status(403).json({ error: "Account pending institutional verification" });
export const validate = (schema) => (req, res, next) => {
  const r = schema.safeParse(req.body);
  if (!r.success) {
    const flat = r.error.flatten();
    const firstField = Object.entries(flat.fieldErrors).find(([, msgs]) => msgs?.length);
    const msg = firstField ? `${firstField[0]}: ${firstField[1][0]}` : "Invalid input";
    return res.status(400).json({ error: msg, details: flat });
  }
  req.body = r.data; next();
};
export const audit = (actorId, action, entityType, entityId, metadata) => AuditLog.create({ actorId, action, entityType, entityId, metadata });
