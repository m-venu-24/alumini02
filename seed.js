import "dotenv/config";
import bcrypt from "bcryptjs";
import { connectDB } from "./config/db.js";
import { User } from "./models/index.js";
await connectDB();
const h = await bcrypt.hash("Password@123", 12);
for (const [name, email, role] of [["Admin", "admin@college.edu", "admin"], ["Dr. Faculty", "faculty@college.edu", "faculty"], ["Asha Student", "student@college.edu", "student"], ["Ravi Alumni", "alumni@college.edu", "alumni"]])
  await User.updateOne({ email }, { name, email, role, passwordHash: h, verificationStatus: "verified" }, { upsert: true });
console.log("Seeded. Password: Password@123"); process.exit();
