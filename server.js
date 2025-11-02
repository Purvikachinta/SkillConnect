//server.js
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const Learner = require('./models/learner');// Adjust path if needed
const Question = require('./models/question');
const Employer = require('./models/employer');
const Skill= require('./models/skills');
const path= require('path');
const bcrypt=require('bcrypt');
const app = express();
const fs = require('fs');
const multer = require('multer'); 
const PORT = 3000;
const sessionFile = path.join(__dirname, 'learner_sessions', 'temp_sessions.json');
const { v4: uuidv4 } = require('uuid');


// ✅ Middleware
app.use(cors());
app.use(express.json());
app.use(express.json({ limit: '10mb' })); // fix 413 error
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Storage engine

// Define storage config for profile pictures
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const dir = path.join(__dirname, "uploads/profilePics");
    fs.mkdirSync(dir, { recursive: true }); // ensure folder exists
    cb(null, dir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname);
    cb(null, `profile_${Date.now()}${ext}`);
  }
});
const uploadProfilePic = multer({ storage });


const certificateStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/certificates');  // ✅ Folder for certificates
  },
  filename: function (req, file, cb) {
    const uniqueName = `cert_${Date.now()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const uploadCertificate = multer({ storage: certificateStorage });




// ✅ MongoDB Connection
mongoose.connect('mongodb://localhost:27017/', {
  useNewUrlParser: true,
  useUnifiedTopology: true
}).then(() => console.log("✅ MongoDB connected"))
  .catch(err => console.error("❌ MongoDB connection error:", err));
const db = mongoose.connection;


function loadSession(email) {
  if (!fs.existsSync(sessionFile)) return null;
  const sessions = JSON.parse(fs.readFileSync(sessionFile, 'utf-8'));
  return sessions[email] || null;
}

function saveSession(email, data) {
  let sessions = {};
  if (fs.existsSync(sessionFile)) {
    sessions = JSON.parse(fs.readFileSync(sessionFile, 'utf-8'));
  }
  sessions[email] = data;
  fs.writeFileSync(sessionFile, JSON.stringify(sessions, null, 2));
}


// ✅ Learner Registration
app.post('/api/learners/register', async (req, res) => {
  try {
    const { email, username, password, mobile } = req.body;

    console.log("Registering:", req.body);

    if (!email || !password || !mobile) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const existing = await Learner.findOne({ email });
    console.log("Checking existing for:", email, "=> Found:", existing);

    if (existing) {
      return res.status(409).json({ message: "User already exists" });
    }
   
    // ✅ Auto-generate unique learnerIndex
    const learnerIndex = await getNextLearnerIndex();
      const hashedPassword = await bcrypt.hash(password, 10); // Salt rounds = 10

    const newLearner = new Learner({
      email,
      username,
      password: hashedPassword,
      mobile,
      learnerIndex
    });

    await newLearner.save();
    res.status(201).json({ message: "Learner registered successfully" });
  } catch (err) {
    console.error("❌ Registration error:", err);

    if (err.code === 11000) {
      return res.status(409).json({ message: "User already exists (duplicate)" });
    }

    res.status(500).json({ message: "Server error" });
  }
});

// Auto-increment helper
async function getNextLearnerIndex() {
  const last = await Learner.findOne().sort({ learnerIndex: -1 }).select('learnerIndex');
  return last && last.learnerIndex != null ? last.learnerIndex + 1 : 1;
}

// ✅ Onboarding Route - Updated for domainSkills
app.post('/api/learners/onboard', async (req, res) => {
  try {
    const {
      email,
      dob,
      gender,
      profilePic,
      personalInfo,
      education,
      sector,
      domainSkills,
      experience,
      profileLink
    } = req.body;

    if (!email) {
      return res.status(400).json({ message: "Email is required" });
    }

    const learner = await Learner.findOne({ email });
    if (!learner) {
      return res.status(404).json({ message: "Learner not found" });
    }

    // ✅ Update learner fields
    learner.profilePic = profilePic;
    learner.gender = gender || learner.gender;
    learner.dob = dob || learner.dob;
    learner.education = education || learner.education;
    learner.sector = sector || learner.sector;
    learner.domainSkills = domainSkills || learner.domainSkills;
    learner.experience = experience || learner.experience;
    learner.profileLink=profileLink||learner.profileLink;

    // ✅ Generate overallProgress from domainSkills (set percentage 0)
    if (Array.isArray(domainSkills)) {
      learner.overallProgress = domainSkills.map(d => ({
        domain: d.domain,
        percentage: 0
      }));
    }

    await learner.save();

    res.status(200).json({ message: "Onboarding completed successfully" });

  } catch (err) {
    console.error("❌ Onboarding error:", err);
    res.status(500).json({ message: "Server error during onboarding" });
  }
});


// ✅ Get Learner Profile Info (updated for domainSkills)
app.get('/api/learners/profile/:email', async (req, res) => {
  try {
    const learner = await Learner.findOne({ email: req.params.email });

    if (!learner) {
      return res.status(404).json({ message: 'Learner not found' });
    }

    res.json({
      email: learner.email,
      username: learner.username,
      profilePic: learner.profilePic || null,
      domainSkills: learner.domainSkills || [],   // ✅ use new combined field
      education: learner.education || [],
      experience: learner.experience || '',
      gender: learner.gender || '',
      dob: learner.dob || '',
      sector: learner.sector || ''
    });

  } catch (err) {
    console.error('❌ Error fetching learner profile:', err);
    res.status(500).json({ message: 'Server error' });
  }
});


// ✅ Learner Login
app.post('/api/learners/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password required" });
    }

    const learner = await Learner.findOne({ email });

    if (!learner) {
      return res.status(401).json({ error: "No user found with this email" });
    }

    // ✅ You can implement real password hashing later (e.g., with bcrypt)
   const isMatch = await bcrypt.compare(password, learner.password);

    if (!isMatch) {
      return res.status(401).json({ error: "Invalid password" });
    }

    res.status(200).json({ message: "Login successful" });
  } catch (err) {
    console.error("Login Error:", err);
    res.status(500).json({ error: "Server error during login" });
  }
});


// --- Get Learner Profile ---
app.get('/api/learner/:email', async (req, res) => {
  const { email } = req.params;
  try {
    let sessions = {};
    if (fs.existsSync(sessionFile)) {
      sessions = JSON.parse(fs.readFileSync(sessionFile, 'utf-8'));
    }

    if (sessions[email]) {
      return res.json(sessions[email]);
    }

    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ error: 'Learner not found' });

    res.json(learner);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load learner' });
  }
});

// --- Save to Session (on edit) ---
app.put('/api/learner/:email', async (req, res) => {
  const email = req.params.email;
  const updatedData = req.body;

  try {
    const profileLink = `http://localhost:3000/view_profile.html?email=${encodeURIComponent(email)}`;
    updatedData.profileLink = profileLink;

    const learner = await Learner.findOneAndUpdate(
      { email },
      { $set: updatedData },
      { new: true, upsert: true }
    );

    res.status(200).json({
      message: 'Profile updated with view link',
      profileLink: profileLink,
      data: learner
    });
  } catch (err) {
    console.error('Error updating learner:', err);
    res.status(500).json({ error: 'Failed to update learner profile' });
  }
});


// ✅ Update specific skill under domain
app.put('/api/learner/:email/update-skill', async (req, res) => {
  const { email } = req.params;
  const { skill, domain, percentage, verified } = req.body;

  try {
    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ error: "Learner not found" });

    if (!learner.domainSkills) learner.domainSkills = [];

    // Find or create domain object
    let domainObj = learner.domainSkills.find(d => d.domain === domain);
    if (!domainObj) {
      domainObj = { domain, skills: [] };
      learner.domainSkills.push(domainObj);
    }

    // Check if skill already exists in domain
    const existingSkill = domainObj.skills.find(s => s.name === skill);
    if (existingSkill) {
      existingSkill.percentage = percentage;
      existingSkill.verified = verified;
    } else {
      domainObj.skills.push({ name: skill, percentage, verified });
    }

    // Save the updated learner
    await Learner.updateOne({ email }, { $set: { domainSkills: learner.domainSkills } });
    res.json({ message: "Skill updated" });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to update skill" });
  }
});



//Load questions
app.get('/api/questions', async (req, res) => {
  const { domain, skill } = req.query;

  if (!domain || !skill) {
    return res.status(400).json({ message: 'Missing domain or skill' });
  }

  try {
    const questions = await Question.find({
      domain: { $regex: new RegExp(`^${domain}$`, 'i') },
      skill: { $regex: new RegExp(`^${skill}$`, 'i') }
    });

    if (!questions.length) {
      return res.status(404).json({ message: 'No questions found for this skill/domain' });
    }

    res.json(questions);
  } catch (err) {
    console.error("❌ Error fetching questions:", err);
    res.status(500).json({ message: 'Server error while fetching questions' });
  }
});

app.post('/api/learner/:email/uploadProfilePic', uploadProfilePic.single('profilePic'), async (req, res) => {
  const { email } = req.params;
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });

  try {
    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ error: "Learner not found" });

    // Optional: delete previous profile picture if exists
    if (learner.profilePic) {
      const oldPath = path.join(__dirname, learner.profilePic);
      fs.unlink(oldPath, (err) => {
        if (err) console.warn("Couldn't delete old profile picture:", err.message);
      });
    }

    // Update with new path
    const relativePath = `/uploads/profilePics/${req.file.filename}`;
    learner.profilePic = relativePath;

    await learner.save(); // ✅ This line is crucial

    res.json({ message: "Profile picture uploaded", profilePic: relativePath });
  } catch (err) {
    console.error("Upload error:", err);
    res.status(500).json({ error: "Server error" });
  }
});



// --- Upload Certificate ---


// POST /api/learner/:email/uploadCertificate
app.post('/api/learner/:email/uploadCertificate', uploadCertificate.single('certificate'), async (req, res) => {
  const { email } = req.params;
  const { title, issuer, date } = req.body;

  if (!req.file) {
    return res.status(400).json({ error: 'Certificate file missing' });
  }

  try {
    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ error: 'Learner not found' });
    // Fix invalid empty fields
if (typeof learner.work === "string") learner.work = [];
if (typeof learner.skills === "string") learner.skills = [];
if (typeof learner.education === "string") learner.education = [];
if (typeof learner.certs === "string") learner.certs = [];
if (typeof learner.languages === "string") learner.languages = [];


    // ✅ Check if the same certificate already exists
    // Utility to format just the date part
const formatDate = d => new Date(d).toISOString().split("T")[0];

const alreadyExists = learner.certs.some(cert =>
  cert.title === title &&
  cert.issuer === issuer &&
  formatDate(cert.date) === formatDate(date)
);


    if (alreadyExists) {
      // Optional: delete file if not used
      const filePath = path.join(__dirname, 'uploads/certificates', req.file.filename);
      fs.unlink(filePath, () => {});
      return res.status(409).json({ error: 'Duplicate certificate already exists' });
    }

    const cert = {
      title,
      issuer,
      date: new Date(date),
      file: `/uploads/certificates/${req.file.filename}`
    };

    learner.certs.push(cert);
    await learner.save();

    res.json({ message: 'Certificate uploaded', cert });
  } catch (err) {
    console.error("Upload error:", err);
    res.status(500).json({ error: 'Server error' });
  }
});

// --- Delete Certificate ---
app.delete('/api/learner/:email/deleteCertificate/:filename', async (req, res) => {
  const { email, filename } = req.params;

  try {
    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ error: 'Learner not found' });

    learner.certs = learner.certs.filter(cert => !cert.file.includes(filename));
    await learner.save();

    // Remove file from server
    const filePath = path.join(__dirname, 'uploads', 'certificates', filename);
    fs.unlink(filePath, err => {
      if (err) console.warn("File not found on server:", filePath);
    });

    res.json({ message: 'Certificate deleted' });
  } catch (err) {
    console.error("Delete error:", err);
    res.status(500).json({ error: 'Failed to delete certificate' });
  }
});

app.post('/api/learner/:email/work', async (req, res) => {
  const { email } = req.params;
  const work = req.body;

  try {
    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ error: 'Learner not found' });

    learner.work.push(work);
    await learner.save();

    res.json({ message: 'Work added', work });
  } catch (err) {
    console.error("Add work error:", err);
    res.status(500).json({ error: 'Failed to add work' });
  }
});

app.delete('/api/learner/:email/work/:index', async (req, res) => {
  const { email, index } = req.params;

  try {
    const learner = await Learner.findOne({ email });
    if (!learner || !Array.isArray(learner.work)) {
      return res.status(404).json({ error: 'Learner not found or work not initialized' });
    }

    learner.work.splice(index, 1);
    await learner.save();

    res.json({ message: 'Work entry deleted' });
  } catch (err) {
    console.error("Delete work error:", err);
    res.status(500).json({ error: 'Failed to delete work entry' });
  }
});


app.post('/api/learner/:email/education', async (req, res) => {
  const { email } = req.params;
  const education = req.body;

  try {
    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ error: 'Learner not found' });

    learner.education.push(education);
    await learner.save();

    res.json({ message: 'Education added', education });
  } catch (err) {
    console.error("Add education error:", err);
    res.status(500).json({ error: 'Failed to add education' });
  }
});


app.delete('/api/learner/:email/education/:index', async (req, res) => {
  const { email, index } = req.params;

  try {
    const learner = await Learner.findOne({ email });
    if (!learner || !Array.isArray(learner.education)) {
      return res.status(404).json({ error: 'Learner not found or education not initialized' });
    }

    learner.education.splice(index, 1);
    await learner.save();

    res.json({ message: 'Education entry deleted' });
  } catch (err) {
    console.error("Delete education error:", err);
    res.status(500).json({ error: 'Failed to delete education entry' });
  }
});



app.post('/api/test-submission', async (req, res) => {
  try {
    const { email, domain, skill, score, total, answers, timestamp } = req.body;
    console.log(`📥 Test submitted by ${email} for ${skill} (${score}/${total})`);

    // You can later store this in a DB if needed. For now, just acknowledge.
    res.status(200).json({ message: 'Test submitted successfully' });
  } catch (err) {
    console.error("❌ Error submitting test:", err);
    res.status(500).json({ error: 'Test submission failed' });
  }
});

app.put('/api/learner/:email/update-overall', async (req, res) => {
  try {
    const email = req.params.email;
    const { domain, percentage } = req.body;

    const learner = await db.collection('learners').findOne({ email });
    if (!learner) return res.status(404).json({ error: 'Learner not found' });

    let overallProgress = learner.overallProgress || [];

    const index = overallProgress.findIndex(item => item.domain.toLowerCase() === domain.toLowerCase());
    if (index !== -1) {
      overallProgress[index].percentage = percentage;
    } else {
      overallProgress.push({ domain, percentage });
    }

    await db.collection('learners').updateOne(
      { email },
      { $set: { overallProgress } }
    );

    res.status(200).json({ message: 'Overall progress updated' });
  } catch (err) {
    console.error("Error updating overall progress:", err);
    res.status(500).json({ error: 'Server error' });
  }
});


// ✅ Employer Registration Route
app.post('/api/employers/register', async (req, res) => {
  try {
    const { firstName, lastName, dob, gender, email, password, jobPosition, company } = req.body;

    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({ message: 'All required fields must be filled' });
    }

    const existing = await Employer.findOne({ email });
    if (existing) {
      return res.status(409).json({ message: 'Employer already exists with this email' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const employer = new Employer({
      firstName,
      lastName,
      dob,
      gender,
      email,
      password: hashedPassword,
      jobPosition,
      company,
      jobs: [] // initial empty jobs array
    });

    await employer.save();
    res.status(201).json({ message: 'Employer registered successfully' });
  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ message: 'Server error during registration' });
  }
});

// POST /api/employers/login
app.post('/api/employers/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validate inputs
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    // Find employer by email
    const employer = await Employer.findOne({ email });

    if (!employer) {
      return res.status(401).json({ message: 'Employer not found' });
    }

    // Ensure password is hashed and present in DB
    if (!employer.password) {
      return res.status(500).json({ message: 'Stored password missing. Please re-register.' });
    }

    // Compare entered password with stored hash
    const isMatch = await bcrypt.compare(password, employer.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Incorrect password' });
    }

    // Login success
    res.status(200).json({
      message: 'Login successful',
      email: employer.email,
      name: employer.name,
    });

  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ message: 'Server error during login' });
  }
});

app.get('/api/employers', async (req, res) => {
  try {
    const email = req.query.email;
    if (email) {
      const employer = await Employer.findOne({ email });
      if (!employer) return res.status(404).json({ message: 'Employer not found' });
      return res.json([employer]); // frontend expects an array
    }

    // If no email, return all employers
    const employers = await Employer.find();
    res.json(employers);
  } catch (err) {
    console.error('Error fetching employers:', err);
    res.status(500).json({ message: 'Error fetching employers' });
  }
});


// GET skills for a given job title
app.get('/api/skills', async (req, res) => {
  try {
    const jobTitle = req.query.jobTitle;
    const skillDoc = await Skill.findOne({ jobTitle });

    if (!skillDoc) {
      return res.status(404).json({ error: 'Skills not found for this job title' });
    }

    res.json(skillDoc.skills);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


// POST job for an employer (with skills + proficiency)
app.post('/api/employers/:email/jobs', async (req, res) => {
  const { email } = req.params;
  const { title, description, salary, skills,qualification,experience,applicationLink } = req.body;

  // Basic validation
  if (!title || !description) {
    return res.status(400).json({ message: 'Title and description are required' });
  }

  // Ensure skills is always an array of { skill, proficiency }
  let formattedSkills = [];
  if (Array.isArray(skills)) {
    formattedSkills = skills
      .filter(s => s && s.skill) // remove null/empty
      .map(s => ({
        skill: s.skill,
        proficiency: s.proficiency || ""
      }));
  }

  const newJob = {
    id: new mongoose.Types.ObjectId(),
    title,
    description,
    salary: salary || "",
    qualification: qualification,
    experience:experience,
    applicationLink:applicationLink,
    status: "active",
    applicants: [],
    skills: formattedSkills,
    postedDate: new Date()
  };

  try {
    const updatedEmployer = await Employer.findOneAndUpdate(
      { email },
      { $push: { jobs: newJob } },
      { new: true }
    );

    if (!updatedEmployer) {
      return res.status(404).json({ message: 'Employer not found' });
    }

    res.status(200).json({
      message: 'Job added successfully',
      job: newJob,
      employer: updatedEmployer
    });
  } catch (error) {
    console.error('Error while adding job:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// GET all jobs for an employer
app.get('/api/employers/:email/jobs', async (req, res) => {
  const { email } = req.params;

  try {
    const employer = await Employer.findOne({ email });
    if (!employer) {
      return res.status(404).json({ message: 'Employer not found' });
    }

    res.json(employer.jobs);
  } catch (err) {
    console.error('Fetch jobs error:', err);
    res.status(500).json({ message: 'Failed to fetch jobs' });
  }
});


// Get Single Job
app.get('/api/employers/:email/jobs/:jobId', async (req, res) => {
  try {
    const { email, jobId } = req.params;
    const employer = await Employer.findOne({ email });
    if (!employer) return res.status(404).json({ error: 'Employer not found' });

    // ✅ Match by job.id, not _id
    const job = employer.jobs.find(j => j.id === jobId);

    if (!job) return res.status(404).json({ error: 'Job not found' });

    res.json(job);
  } catch (err) {
    console.error('Error fetching job:', err);
    res.status(500).json({ error: 'Error fetching job' });
  }
});


// ----- Update Job Route -----
app.put('/api/employers/:email/jobs/:jobId', async (req, res) => {
  try {
    const { email, jobId } = req.params;
    const jobData = req.body;

    // Ensure jobData keeps its id
    jobData.id = jobId;

    const employer = await Employer.findOneAndUpdate(
      { email: email, "jobs.id": jobId },   // match by custom id
      { $set: { "jobs.$": jobData } },      // replace only that array element
      { new: true }
    );

    if (!employer) {
      return res.status(404).json({ error: 'Job not found' });
    }

    res.json({ message: 'Job updated successfully', job: jobData });
  } catch (err) {
    console.error('Update Job Error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});





// ✅ Delete Job Route
app.delete('/api/employers/:email/jobs/:jobId', async (req, res) => {
  try {
    const { email, jobId } = req.params;

    const employer = await Employer.findOneAndUpdate(
      { email },
      { $pull: { jobs: { id: jobId } } },  // <-- remove by job.id
      { new: true }
    );

    if (!employer) {
      return res.status(404).json({ error: 'Job not found' });
    }

    res.json({ message: 'Job deleted successfully' });
  } catch (err) {
    console.error('Error deleting job:', err);
    res.status(500).json({ error: 'Server error deleting job' });
  }
});


// Get applicants for a specific job
app.get("/api/employers/:employerId/jobs/:jobId/applicants", async (req, res) => {
  try {
    const { employerId, jobId } = req.params;

    const employer = await Employer.findById(employerId);
    if (!employer) {
      return res.status(404).json({ error: "Employer not found" });
    }

    // Find job by custom "id"
    const job = employer.jobs.find(j => j.id === jobId);
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }

    res.json({ applicants: job.applicants || [] });
  } catch (err) {
    console.error("Error fetching applicants:", err);
    res.status(500).json({ error: "Server error" });
  }
});




// Inside job creation API
/*app.post('/api/employers/:email/jobs', async (req, res) => {
  try {
    const employer = await Employer.findOne({ email: req.params.email });
    if (!employer) return res.status(404).json({ error: 'Employer not found' });

    const newJob = {
      id: uuidv4(),   // ✅ Generate unique job ID
      title: req.body.title,
      description: req.body.description,
      skills: req.body.skills || [],
      qualification: req.body.qualification,
      experience: req.body.experience,
      salary: req.body.salary,
      applicationLink: req.body.applicationLink,
      status: 'active',
      applicants: []
    };

    employer.jobs.push(newJob);
    await employer.save();

    res.status(201).json(newJob);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
*/


/*
// Apply to a job
app.post('/api/employers/:employerEmail/jobs/:jobId/apply', async (req, res) => {
  try {
    const { employerEmail, jobId } = req.params;
    const { learnerEmail } = req.body;

    // Find learner
    const learner = await Learner.findOne({ email: learnerEmail });
    if (!learner) {
      return res.status(404).json({ message: "Learner not found" });
    }

    // Find employer
    const employer = await Employer.findOne({ email: employerEmail });
    if (!employer) {
      return res.status(404).json({ message: "Employer not found" });
    }

    // ✅ Match against `id` instead of `_id`
    const job = employer.jobs.find(j => String(j.id) === String(jobId));
    if (!job) {
      return res.status(404).json({ message: "Job not found" });
    }

    // Check if already applied
    if (job.applicants.some(a => a.email === learnerEmail)) {
      return res.status(400).json({ message: "Already applied" });
    }

    // Add learner to job's applicants
    job.applicants.push({
      email: learner.email,
      name: learner.username,
      status: "applied",
      appliedAt: new Date()
    });

    // Add job to learner's appliedJobs
    learner.appliedJobs.push({
      jobId: job.id,  // ✅ keep consistent
      employerEmail: employer.email,
      title: job.title,
      status: "applied",
      appliedAt: new Date()
    });

    // Save both
    await employer.save();
    await learner.save();

    res.json({ message: "Application successful" });
  } catch (error) {
    console.error("Apply Job Error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// 2️⃣ Save Application in Learner side
app.post("/api/learner/:email/appliedJobs", async (req, res) => {
  try {
    const { jobId, title, company, postedByEmail } = req.body;
    const { email } = req.params;

    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ error: "Learner not found" });

    // Prevent duplicate entries
    const alreadyApplied = learner.appliedJobs.some(j => j.jobId === jobId);
    if (!alreadyApplied) {
      learner.appliedJobs.push({
        jobId,
        postedByEmail,
        title,
        company
      });
      await learner.save();
    }

    res.json({ message: "✅ Learner applied successfully (Learner side)" });
  } catch (err) {
    console.error("Learner apply error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

// Learner withdraws from a job
app.post('/api/employers/:email/jobs/:jobId/withdraw', async (req, res) => {
  const { email, jobId } = req.params;
  const { learnerEmail } = req.body;

  try {
    const employer = await Employer.findOne({ email });
    if (!employer) {
      return res.status(404).json({ message: 'Employer not found' });
    }

    const job = employer.jobs.find(job => job.id.toString() === jobId);
    if (!job) {
      return res.status(404).json({ message: 'Job not found' });
    }

    // Remove learner from applicants
    job.applicants = job.applicants.filter(applicant => applicant !== learnerEmail);
    await employer.save();

    // Update learner DB
    const learner = await Learner.findOne({ email: learnerEmail });
    if (learner) {
      learner.appliedJobs = learner.appliedJobs.filter(j => j.jobId.toString() !== jobId);
      await learner.save();
    }

    res.status(200).json({
      message: 'Application withdrawn successfully',
      jobApplicants: job.applicants,
      learnerAppliedJobs: learner ? learner.appliedJobs : []
    });
  } catch (error) {
    console.error('Error withdrawing from job:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

*/




// Apply to a job
app.post('/api/employers/:employerEmail/jobs/:jobId/apply', async (req, res) => {
  try {
    const { employerEmail, jobId } = req.params;
    const { email, profileLink } = req.body;

    // 1. Get learner with all skills
    const learner = await Learner.findOne({ email });
    if (!learner) {
      return res.status(404).json({ message: "Learner not found" });
    }

    // 2. Flatten skills from all domains
    const learnerSkills = learner.domainSkills.flatMap(d =>
      d.skills.map(s => ({
        skill: s.name,
        proficiency: s.percentage,
      }))
    );

    // 3. Find employer + job
    const employer = await Employer.findOne({ email: employerEmail });
    if (!employer) {
      return res.status(404).json({ message: "Employer not found" });
    }

    const job = employer.jobs.find(j => j.id === jobId);
    if (!job) {
      return res.status(404).json({ message: "Job not found" });
    }

    // 4. Add applicant
    job.applicants.push({
      name: learner.username,
      email: learner.email,
      skills: learnerSkills,   // ✅ full object array, not strings
      profileLink: profileLink || learner.profileLink || "#"
    });

    await employer.save();

    res.json({ message: "Applied successfully" });

  } catch (err) {
    console.error("Apply API Error:", err);
    res.status(500).json({ message: "Internal server error", error: err.message });
  }
});


// Add a job object to learner's appliedJobs array
app.put("/api/learners/:email/applied-jobs", async (req, res) => {
  const { email } = req.params;
  const { job } = req.body; // job = { id, postedByEmail }

  try {
    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ message: "Learner not found" });

    // Avoid duplicates
    const alreadyApplied = learner.appliedJobs.some(j => j.id === job.id && j.postedByEmail === job.postedByEmail);
    if (!alreadyApplied) {
      learner.appliedJobs.push(job);
      await learner.save();
    }

    res.json({ message: "Applied job added to learner record", appliedJobs: learner.appliedJobs });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});



// Learner withdraws
app.delete('/api/employers/:email/jobs/:jobId/apply', async (req, res) => {
  try {
    const { learnerEmail } = req.body;
    const emp = await Employer.findOne({ email: req.params.email });
    if (!emp) return res.status(404).json({ message: 'Employer not found' });

    const job = emp.jobs.find(j => j.id === req.params.jobId);
    if (!job) return res.status(404).json({ message: 'Job not found' });

    job.applicants = job.applicants.filter(a => a.email !== learnerEmail);
    await emp.save();
    res.json({ message: 'Withdrawn' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Remove a job from learner's appliedJobs array
app.delete("/api/learners/:email/applied-jobs", async (req, res) => {
  const { email } = req.params;
  const { job } = req.body; // { id, postedByEmail }

  try {
    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ message: "Learner not found" });

    learner.appliedJobs = learner.appliedJobs.filter(
      j => !(j.id === job.id && j.postedByEmail === job.postedByEmail)
    );

    await learner.save();
    res.json({ message: "Application withdrawn from learner record", appliedJobs: learner.appliedJobs });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});




app.put('/api/learner/:email/update', async (req, res) => {
  try {
    const { email } = req.params;
    const {
      personalInfo,
      education,
      sector,
      domainSkills,
      experience
    } = req.body;

    const learner = await Learner.findOne({ email });
    if (!learner) return res.status(404).json({ message: "Learner not found" });

    learner.gender = personalInfo?.gender || learner.gender;
    learner.dob = personalInfo?.dob || learner.dob;
    learner.education = education || learner.education;
    learner.sector = sector || learner.sector;
    learner.domainSkills = domainSkills || learner.domainSkills;
    learner.experience = experience || learner.experience;

    // Update overallProgress too
    if (domainSkills) {
      learner.overallProgress = domainSkills.map(d => ({
        domain: d.domain,
        percentage: 0
      }));
    }

    await learner.save();
    res.json({ message: "Profile updated successfully" });
  } catch (err) {
    console.error("Profile update error:", err);
    res.status(500).json({ message: "Server error" });
  }
});


app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
