const mongoose = require("mongoose");
const fs = require("fs");
const path = require("path");
const Skill = require("./models/skills");

const MONGO_URI = 'mongodb://localhost:27017/'; 

mongoose
  .connect(MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(async () => {
    console.log("✅ Connected to MongoDB");

    try {
      const skillsFilePath = path.join(__dirname, "sendskills.json");
      const skillsData = JSON.parse(fs.readFileSync(skillsFilePath, "utf-8"));

      // Insert data
      const result = await Skill.insertMany(skillsData);
      console.log(`✅ ${result.length} skill(s) inserted successfully`);
    } catch (err) {
      console.error("❌ Error inserting skills:", err);
    } finally {
      mongoose.connection.close();
    }
  })
  .catch((err) => {
    console.error("❌ MongoDB connection error:", err);
  });
