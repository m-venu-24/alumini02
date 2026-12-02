import "dotenv/config";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectDB } from "./config/db.js";
import { User } from "./models/index.js";

await connectDB();
const passwordHash = await bcrypt.hash(randomUUID(), 10);
const demos = [
  {
    name: "Demo Alumni Asha",
    email: "demo.birthday.asha@example.invalid",
    role: "alumni",
    dateOfBirth: new Date(Date.UTC(2000, 11, 3)),
    profile: { department: "Computer Science", batch: "2020", employer: "Demo Company", jobTitle: "Software Engineer" },
  },
  {
    name: "Demo Student Ravi",
    email: "demo.birthday.ravi@example.invalid",
    role: "student",
    dateOfBirth: new Date(Date.UTC(2002, 11, 13)),
    profile: { department: "Information Technology", year: 3 },
  },
];

for (const demo of demos) {
  const { dateOfBirth, ...newRecord } = demo;
  await User.updateOne(
    { email: demo.email },
    {
      $set: { dateOfBirth },
      $setOnInsert: { ...newRecord, passwordHash, verificationStatus: "verified", accountStatus: "active" },
    },
    { upsert: true },
  );
}

console.log("Birthday demo members are ready; existing records were left unchanged.");
await mongoose.disconnect();
