import mongoose from "mongoose";

export const connectDB = () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI environment variable is missing");
  }
  return mongoose.connect(process.env.MONGO_URI).then(() => console.log("MongoDB connected"));
};
