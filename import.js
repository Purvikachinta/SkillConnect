// import.js
const mongoose = require("mongoose");
const fs = require("fs");
const path = require("path");
const Question = require("./models/question"); // ✅ make sure this model file exists

const MONGO_URI = "mongodb://localhost:27017/"; // same as sendskills.js

mongoose
  .connect(MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(async () => {
    console.log("✅ Connected to MongoDB");

    try {
      const questionsFilePath = path.join(__dirname, "questions.json");
      const questionsData = JSON.parse(fs.readFileSync(questionsFilePath, "utf-8"));

      if (!Array.isArray(questionsData)) {
        throw new Error("❌ questions.json must contain an array of question objects");
      }

      // Insert questions
      const result = await Question.insertMany(questionsData);
      console.log(`✅ ${result.length} question(s) inserted successfully`);
    } catch (err) {
      console.error("❌ Error inserting questions:", err);
    } finally {
      mongoose.connection.close();
      console.log("🔒 MongoDB connection closed");
    }
  })
  .catch((err) => {
    console.error("❌ MongoDB connection error:", err);
  });
