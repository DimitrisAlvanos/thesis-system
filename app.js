// server/app.js
require("dotenv").config();

const path = require("path");
const express = require("express");
const session = require("express-session");
const bcrypt = require("bcrypt");
const multer = require("multer");
const db = require("./db");

const app = express();

// -------------------- MIDDLEWARE --------------------
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: "lax" },
  })
);

// Serve static frontend
app.use(express.static(path.join(__dirname, "..", "public")));

// Serve uploaded PDFs
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads")));

// -------------------- AUTH HELPERS --------------------
function requireAuth(req, res, next) {
  if (req.session?.user) return next();
  return res.redirect("/login.html");
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.session?.user) return res.redirect("/login.html");
    if (req.session.user.role !== role) return res.status(403).send("Forbidden");
    next();
  };
}




//---GRADING HELPERS----
const GRADE_CRITERIA = [
  {
    key: "quality_goals",
    label: "Ποιότητα της Δ.Ε. & βαθμός εκπλήρωσης στόχων (60%)",
    weight: 0.60,
    max: 10,
  },
  {
    key: "duration",
    label: "Χρονικό διάστημα εκπόνησης (15%)",
    weight: 0.15,
    max: 10,
  },
  {
    key: "text_deliverables",
    label: "Ποιότητα/πληρότητα κειμένου & παραδοτέων (15%)",
    weight: 0.15,
    max: 10,
  },
  {
    key: "presentation",
    label: "Συνολική εικόνα παρουσίασης (10%)",
    weight: 0.10,
    max: 10,
  },
];



async function canGradeTopic(db, topicId, userId) {
  // 1) topic υπάρχει;
  const [[t]] = await db.query(
    "SELECT id, instructor_id, grading_enabled, grading_enabled_at FROM topics WHERE id=?",
    [topicId]
  );
  if (!t) return { ok: false, status: 404, message: "Topic not found" };

  // 2) supervisor;
  if (t.instructor_id === userId) {
    return { ok: true, isSupervisor: true, topic: t };
  }

  // 3) committee member accepted invitation;
  const [inv] = await db.query(
    "SELECT 1 FROM committee_invitations WHERE topic_id=? AND instructor_id=? AND status='ACCEPTED' LIMIT 1",
    [topicId, userId]
  );
  if (inv.length === 0) return { ok: false, status: 403, message: "Forbidden" };

  return { ok: true, isSupervisor: false, topic: t };
}





async function forbidIfCompleted(topicId, res) {
  const [[row]] = await db.query(
    "SELECT status FROM topics WHERE id = ?",
    [topicId]
  );

  if (!row) {
    res.status(404).json({ ok: false, message: "Topic not found" });
    return true;
  }

  if (row.status === "COMPLETED") {
    res.status(409).json({
      ok: false,
      message: "Η διπλωματική είναι COMPLETED. Δεν επιτρέπεται αλλαγή βαθμών."
    });
    return true;
  }

  return false;
}


//---------(escape + parsing dates)-----
function escXml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function parseISODateOnly(s) {
  // δέχεται YYYY-MM-DD
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return s;
}




//---- Helper πρόσβασης για instructors---------
async function instructorCanViewTopic(instructorId, topicId) {
  // supervisor
  const [supRows] = await db.query(
    "SELECT id FROM topics WHERE id=? AND instructor_id=?",
    [topicId, instructorId]
  );
  if (supRows.length) return true;

  // accepted committee member
  const [comRows] = await db.query(
    `SELECT id
     FROM committee_invitations
     WHERE topic_id=? AND instructor_id=? AND status='ACCEPTED'
     LIMIT 1`,
    [topicId, instructorId]
  );
  return comRows.length > 0;
}

// -------------------- MULTER (PDF UPLOAD) --------------------
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, "..", "uploads")),
  filename: (req, file, cb) => {
    const safe = Date.now() + "-" + file.originalname.replace(/\s+/g, "_");
    cb(null, safe);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
});


// -------- JSON upload (memory) for secretariat imports --------
const uploadJson = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2MB
  fileFilter: (req, file, cb) => {
    const ok =
      file.mimetype === "application/json" ||
      file.originalname.toLowerCase().endsWith(".json");
    cb(ok ? null : new Error("Only JSON files are allowed"), ok);
  },
});

// -------------------- PAGES --------------------
app.get("/", (req, res) => {
  if (!req.session?.user) {
    return res.redirect("/login.html");
  }

  const role = req.session.user.role;

  if (role === "STUDENT") return res.redirect("/student.html");
  if (role === "INSTRUCTOR") return res.redirect("/instructor.html");
  if (role === "SECRETARIAT") return res.redirect("/secretariat.html");

  // fallback
  return res.redirect("/login.html");
});




app.get("/student.html", requireRole("STUDENT"), (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "student.html"));
});

app.get("/instructor.html", requireRole("INSTRUCTOR"), (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "instructor.html"));
});

app.get("/secretariat.html", requireRole("SECRETARIAT"), (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "secretariat.html"));
});

// -------------------- API: AUTH --------------------
app.get("/api/me", (req, res) => {
  if (!req.session?.user) return res.status(401).json({ ok: false });
  res.json({ ok: true, user: req.session.user });
});

app.post("/api/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ ok: false, message: "Missing credentials" });
    }

    const [rows] = await db.query(
      "SELECT id, username, password_hash, role FROM users WHERE username = ?",
      [username]
    );

    if (rows.length === 0) {
      return res.status(401).json({ ok: false, message: "Invalid credentials" });
    }

    const user = rows[0];
    const match = await bcrypt.compare(password, user.password_hash);

    if (!match) {
      return res.status(401).json({ ok: false, message: "Invalid credentials" });
    }

    req.session.user = { id: user.id, username: user.username, role: user.role };
    return res.json({ ok: true, user: req.session.user });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, message: "Server error" });
  }
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("connect.sid");
    res.json({ ok: true });
  });
});

// -------------------- API: TOPICS (INSTRUCTOR) --------------------
// Create topic + optional PDF upload
app.post("/api/topics", requireRole("INSTRUCTOR"), upload.single("pdf"), async (req, res) => {
  try {
    const { title, summary } = req.body;
    if (!title) return res.status(400).json({ ok: false, message: "Title required" });

    const pdfFilename = req.file ? req.file.filename : null;
    const instructorId = req.session.user.id;

    await db.query(
      "INSERT INTO topics (title, summary, pdf_filename, instructor_id) VALUES (?, ?, ?, ?)",
      [title, summary || "", pdfFilename, instructorId]
    );

    return res.json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, message: "Server error" });
  }
});

// Instructor: list my topics
app.get("/api/my-topics", requireRole("INSTRUCTOR"), async (req, res) => {
  try {
    const instructorId = req.session.user.id;

    const [rows] = await db.query(
      `SELECT t.id, t.title, t.summary, t.pdf_filename, t.status, t.created_at, t.active_at, t.grading_enabled, t.grading_enabled_at,
          u.username AS reserved_student
   FROM topics t
   LEFT JOIN users u ON u.id = t.reserved_student_id
   WHERE t.instructor_id=?
   ORDER BY t.id DESC`,
      [instructorId]
    );

    return res.json({ ok: true, topics: rows });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, message: "Server error" });
  }
});

// Student: list OPEN topics
app.get("/api/open-topics", requireRole("STUDENT"), async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT t.id, t.title, t.summary, t.pdf_filename, t.created_at,
              u.username AS instructor
       FROM topics t
       JOIN users u ON u.id = t.instructor_id
       WHERE t.status='OPEN'
       ORDER BY t.id DESC`
    );

    return res.json({ ok: true, topics: rows });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, message: "Server error" });
  }
});




//------GET STATS------

app.get("/api/instructor/stats", requireRole("INSTRUCTOR"), async (req, res) => {
  try {
    const instructorId = req.session.user.id;

    // -------------------------
    // A) Επιβλέπων (supervised)
    // -------------------------

    // συνολικό πλήθος διπλωματικών που επιβλέπει
    const [[supCount]] = await db.query(
      `SELECT COUNT(*) AS cnt
       FROM topics t
       WHERE t.instructor_id = ?`,
      [instructorId]
    );

    // μέσος χρόνος περάτωσης (σε ημέρες) για όσες έχουν active_at & presentation_at
    const [[supAvgDays]] = await db.query(
      `SELECT AVG(TIMESTAMPDIFF(SECOND, t.active_at, t.completed_at) / 86400) AS avg_days
       FROM topics t
       
       WHERE t.instructor_id = ?
         AND t.active_at IS NOT NULL
         AND t.completed_at IS NOT NULL`,
      [instructorId]
    );

    // μέσος βαθμός: για κάθε topic βρίσκουμε AVG(grade totals) από topic_grades και μετά AVG στα topics
    const [[supAvgGrade]] = await db.query(
      `SELECT AVG(x.topic_avg) AS avg_grade
       FROM (
         SELECT g.topic_id, AVG(g.total) AS topic_avg
         FROM topic_grades g
         JOIN topics t ON t.id = g.topic_id
         WHERE t.instructor_id = ?
         GROUP BY g.topic_id
       ) x`,
      [instructorId]
    );

    // -------------------------
    // B) Μέλος τριμελούς (committee)
    // χρησιμοποιούμε τον  πίνακα committee_invitations
    // -------------------------

    // συνολικό πλήθος διπλωματικών που είναι ACCEPTED μέλος τριμελούς
    const [[comCount]] = await db.query(
      `SELECT COUNT(DISTINCT ci.topic_id) AS cnt
       FROM committee_invitations ci
       WHERE ci.instructor_id = ?
         AND ci.status = 'ACCEPTED'`,
      [instructorId]
    );

    // μέσος χρόνος περάτωσης (σε ημέρες) για αυτές τις διπλωματικές
    const [[comAvgDays]] = await db.query(
      `SELECT AVG(TIMESTAMPDIFF(SECOND, t.active_at, t.completed_at) / 86400) AS avg_days
       FROM committee_invitations ci
       JOIN topics t ON t.id = ci.topic_id
       
       WHERE ci.instructor_id = ?
         AND ci.status = 'ACCEPTED'
         AND t.active_at IS NOT NULL
         AND t.completed_at IS NOT NULL`,
      [instructorId]
    );

    // μέσος βαθμός για διπλωματικές που είναι μέλος τριμελούς
    const [[comAvgGrade]] = await db.query(
      `SELECT AVG(x.topic_avg) AS avg_grade
       FROM (
         SELECT g.topic_id, AVG(g.total) AS topic_avg
         FROM topic_grades g
         JOIN committee_invitations ci ON ci.topic_id = g.topic_id
         WHERE ci.instructor_id = ?
           AND ci.status = 'ACCEPTED'
         GROUP BY g.topic_id
       ) x`,
      [instructorId]
    );

    // καθάρισμα null -> 0/ null
    const cleanNum = (v) => (v === null || v === undefined ? null : Number(v));

    res.json({
      ok: true,
      supervised: {
        count: Number(supCount?.cnt || 0),
        avg_completion_days: cleanNum(supAvgDays?.avg_days),
        avg_grade: cleanNum(supAvgGrade?.avg_grade),
      },
      committee: {
        count: Number(comCount?.cnt || 0),
        avg_completion_days: cleanNum(comAvgDays?.avg_days),
        avg_grade: cleanNum(comAvgGrade?.avg_grade),
      },
    });
  } catch (err) {
    console.error("INSTRUCTOR STATS ERROR:", err);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});


// ----------- EDIT TOPIC (INSTRUCTOR) -----------

// Πάρε ένα θέμα (για edit)
app.get("/api/topics/:id", requireRole("INSTRUCTOR"), async (req, res) => {
  try {
    const topicId = Number(req.params.id);
    const instructorId = req.session.user.id;

    const [rows] = await db.query(
      "SELECT id, title, summary FROM topics WHERE id=? AND instructor_id=?",
      [topicId, instructorId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ ok: false, message: "Topic not found" });
    }

    res.json({ ok: true, topic: rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});

// Κάνε update τίτλο + σύνοψη
app.post("/api/topics/:id", requireRole("INSTRUCTOR"), async (req, res) => {
  try {
    const topicId = Number(req.params.id);
    const instructorId = req.session.user.id;
    const { title, summary } = req.body;

    if (!title) {
      return res.status(400).json({ ok: false, message: "Title required" });
    }

    await db.query(
      "UPDATE topics SET title=?, summary=? WHERE id=? AND instructor_id=?",
      [title, summary || "", topicId, instructorId]
    );

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});
// ----------- ASSIGN TOPIC (INSTRUCTOR) -----------
app.post("/api/topics/:id/reserve", requireRole("INSTRUCTOR"), async (req, res) => {
  try {
    const topicId = Number(req.params.id);
    const instructorId = req.session.user.id;
    const { studentUsername } = req.body;

    if (!studentUsername) {
      return res.status(400).json({ ok: false, message: "studentUsername required" });
    }

    // βρες φοιτητή
    const [stuRows] = await db.query(
      "SELECT id FROM users WHERE username=? AND role='STUDENT'",
      [studentUsername]
    );
    if (stuRows.length === 0) {
      return res.status(404).json({ ok: false, message: "Student not found" });
    }
    const studentId = stuRows[0].id;

    // έλεγξε ότι το topic είναι OPEN και ανήκει στον instructor
    const [topicRows] = await db.query(
      "SELECT status, reserved_student_id FROM topics WHERE id=? AND instructor_id=?",
      [topicId, instructorId]
    );
    if (topicRows.length === 0) {
      return res.status(404).json({ ok: false, message: "Topic not found" });
    }
    const topic = topicRows[0];
    if (topic.status !== "OPEN") {
      return res.status(400).json({ ok: false, message: "Topic is not OPEN" });
    }

    // κάνε reserve
    await db.query(
      "UPDATE topics SET status='RESERVED', reserved_student_id=?, reserved_at=NOW() WHERE id=? AND instructor_id=?",
      [studentId, topicId, instructorId]
    );

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});


app.post("/api/topics/:id/unreserve", requireRole("INSTRUCTOR"), async (req, res) => {
  try {
    const topicId = Number(req.params.id);
    const instructorId = req.session.user.id;

    // μόνο αν είναι RESERVED
    const [topicRows] = await db.query(
      "SELECT status FROM topics WHERE id=? AND instructor_id=?",
      [topicId, instructorId]
    );
    if (topicRows.length === 0) {
      return res.status(404).json({ ok: false, message: "Topic not found" });
    }
    if (topicRows[0].status !== "RESERVED") {
      return res.status(400).json({ ok: false, message: "Topic is not RESERVED" });
    }

   await db.query(
  "UPDATE topics SET status='OPEN', reserved_student_id=NULL, reserved_at=NULL, active_at=NULL WHERE id=? AND instructor_id=?",
  [topicId, instructorId]
);


    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});


// Student: my reserved thesis/topic
app.get("/api/my-thesis", requireRole("STUDENT"), async (req, res) => {
  try {
    const studentId = req.session.user.id;

    const [rows] = await db.query(
      `SELECT t.id, t.title, t.summary, t.pdf_filename, t.status, t.reserved_at, t.active_at,
              u.username AS instructor
       FROM topics t
       JOIN users u ON u.id = t.instructor_id
       WHERE t.reserved_student_id = ?
         AND t.status IN ('RESERVED','ACTIVE','UNDER_REVIEW')

       ORDER BY t.reserved_at DESC
       LIMIT 1`,
      [studentId]
    );

    if (rows.length === 0) {
      return res.json({ ok: true, hasThesis: false });
    }

    return res.json({ ok: true, hasThesis: true, thesis: rows[0] });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, message: "Server error" });
  }
});


app.get("/api/instructors", requireRole("STUDENT"), async (req, res) => {
  try {
    const [rows] = await db.query(
      "SELECT id, username FROM users WHERE role='INSTRUCTOR' ORDER BY username"
    );
    res.json({ ok: true, instructors: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});

app.post("/api/invitations", requireRole("STUDENT"), async (req, res) => {
  try {
    const studentId = req.session.user.id;
    const { instructorId } = req.body;

    if (!instructorId) {
      return res.status(400).json({ ok: false, message: "instructorId required" });
    }

    // βρες το RESERVED topic του φοιτητή
    const [tRows] = await db.query(
      "SELECT id FROM topics WHERE reserved_student_id=? AND status IN ('RESERVED','ACTIVE','UNDER_REVIEW') LIMIT 1",
      [studentId]
    );
    if (tRows.length === 0) {
      return res.status(400).json({ ok: false, message: "No RESERVED topic" });
    }
    const topicId = tRows[0].id;

    // max 2 invites (PENDING ή ACCEPTED)
    const [cRows] = await db.query(
      `SELECT COUNT(*) AS cnt
       FROM committee_invitations
       WHERE topic_id=? AND student_id=? AND status IN ('PENDING','ACCEPTED')`,
      [topicId, studentId]
    );
    if (cRows[0].cnt >= 2) {
      return res.status(400).json({ ok: false, message: "You already invited 2 instructors" });
    }

    // create invitation
    await db.query(
      `INSERT INTO committee_invitations (topic_id, student_id, instructor_id)
       VALUES (?, ?, ?)`,
      [topicId, studentId, instructorId]
    );

    res.json({ ok: true });
  } catch (e) {
    // duplicate invite
    if (String(e?.code) === "ER_DUP_ENTRY") {
      return res.status(400).json({ ok: false, message: "Already invited this instructor" });
    }
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});


app.get("/api/my-invitations", requireRole("STUDENT"), async (req, res) => {
  try {
    const studentId = req.session.user.id;

    const [tRows] = await db.query(
      "SELECT id FROM topics WHERE reserved_student_id=? AND status IN ('RESERVED','ACTIVE','UNDER_REVIEW') LIMIT 1",
      [studentId]
    );
    if (tRows.length === 0) return res.json({ ok: true, invitations: [] });

    const topicId = tRows[0].id;

    const [rows] = await db.query(
      `SELECT i.id, i.status, i.invited_at, i.responded_at, u.username AS instructor
       FROM committee_invitations i
       JOIN users u ON u.id = i.instructor_id
       WHERE i.topic_id=? AND i.student_id=?
       ORDER BY i.id DESC`,
      [topicId, studentId]
    );

    res.json({ ok: true, invitations: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});


app.get("/api/invitations/received", requireRole("INSTRUCTOR"), async (req, res) => {
  try {
    const instructorId = req.session.user.id;

    const [rows] = await db.query(
      `SELECT i.id, i.topic_id, i.status, i.invited_at,
              t.title AS topic_title,
              s.username AS student
       FROM committee_invitations i
       JOIN topics t ON t.id = i.topic_id
       JOIN users s ON s.id = i.student_id
       WHERE i.instructor_id=?
       ORDER BY i.id DESC`,
      [instructorId]
    );

    res.json({ ok: true, invitations: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});


app.post("/api/invitations/:id/respond", requireRole("INSTRUCTOR"), async (req, res) => {
  try {
    const instructorId = req.session.user.id;
    const invId = Number(req.params.id);
    const { action } = req.body; // "ACCEPT" | "REJECT"

    if (!["ACCEPT", "REJECT"].includes(action)) {
      return res.status(400).json({ ok: false, message: "action must be ACCEPT or REJECT" });
    }

    const newStatus = action === "ACCEPT" ? "ACCEPTED" : "REJECTED";

    // βρες την πρόσκληση (και ότι ανήκει στον instructor)
    const [invRows] = await db.query(
      "SELECT id, topic_id, student_id, status FROM committee_invitations WHERE id=? AND instructor_id=?",
      [invId, instructorId]
    );
    if (invRows.length === 0) return res.status(404).json({ ok: false, message: "Not found" });
    if (invRows[0].status !== "PENDING") {
      return res.status(400).json({ ok: false, message: "Already responded" });
    }

    const { topic_id: topicId, student_id: studentId } = invRows[0];

    await db.query(
      "UPDATE committee_invitations SET status=?, responded_at=NOW() WHERE id=? AND instructor_id=?",
      [newStatus, invId, instructorId]
    );

    // αν ACCEPTED, έλεγξε αν έγιναν 2 accepted -> topic ACTIVE
    if (newStatus === "ACCEPTED") {
      const [cntRows] = await db.query(
        `SELECT COUNT(*) AS cnt
         FROM committee_invitations
         WHERE topic_id=? AND student_id=? AND status='ACCEPTED'`,
        [topicId, studentId]
      );

     if (cntRows[0].cnt >= 2) {
  await db.query(
    `UPDATE topics
     SET status='ACTIVE',
         active_at = IFNULL(active_at, NOW())
     WHERE id=? AND reserved_student_id=?`,
    [topicId, studentId]
  );
}

    }

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});

// -------------------- GRAMMATREIA --------------------
// SECRETARIAT: list theses (topics) that are ACTIVE (and later UNDER_REVIEW)
app.get("/api/secretariat/theses", requireRole("SECRETARIAT"), async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT t.id, t.title, t.summary, t.status, t.created_at, t.active_at,
              sup.username AS supervisor,
              stu.username AS student,
              t.gs_approval_number, t.gs_approval_year
       FROM topics t
       JOIN users sup ON sup.id = t.instructor_id
       LEFT JOIN users stu ON stu.id = t.reserved_student_id
       WHERE t.status IN ('ACTIVE','UNDER_REVIEW')

       ORDER BY t.id DESC`
    );
    res.json({ ok: true, theses: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});




app.post("/api/secretariat/theses/:id/gs-approval", requireRole("SECRETARIAT"), async (req, res) => {
  try {
    const topicId = Number(req.params.id);
    const { number, year } = req.body;

    if (!number || !year) {
      return res.status(400).json({ ok: false, message: "number and year required" });
    }

    await db.query(
      `UPDATE topics
       SET gs_approval_number=?, gs_approval_year=?
       WHERE id=?`,
      [Number(number), Number(year), topicId]
    );

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});




app.post("/api/secretariat/theses/:id/cancel", requireRole("SECRETARIAT"), async (req, res) => {
  try {
    const topicId = Number(req.params.id);
    const { number, year, reason } = req.body;

    if (!number || !year) {
      return res.status(400).json({ ok: false, message: "GS number and year required" });
    }

    await db.query(
      `UPDATE topics
       SET status='CANCELLED',
           cancelled_gs_number=?,
           cancelled_gs_year=?,
           cancel_reason=?,
           cancelled_by='SECRETARIAT'
       WHERE id=?`,
      [Number(number), Number(year), reason || "", topicId]
    );

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});



// -------- SECRETARIAT: Import JSON per thesis (topic) --------
app.post(
  "/api/secretariat/theses/:id/import-json",
  requireRole("SECRETARIAT"),
  uploadJson.single("json"),
  async (req, res) => {
    try {
      const topicId = Number(req.params.id);
      if (!topicId) return res.status(400).json({ ok: false, message: "Invalid topic id" });

      if (!req.file) {
        return res.status(400).json({ ok: false, message: "JSON file required" });
      }

      let payload;
      try {
        payload = JSON.parse(req.file.buffer.toString("utf-8"));
      } catch {
        return res.status(400).json({ ok: false, message: "Invalid JSON" });
      }

      // Βρες student/supervisor από το topic
      const [tRows] = await db.query(
        `SELECT reserved_student_id AS student_id, instructor_id AS supervisor_id
         FROM topics
         WHERE id=?`,
        [topicId]
      );

      if (!tRows.length) {
        return res.status(404).json({ ok: false, message: "Topic not found" });
      }

      const studentId = tRows[0].student_id || null;
      const supervisorId = tRows[0].supervisor_id || null;

      let updated = 0;

      // 1) Student profile (αν υπάρχει student + payload.student)
      if (studentId && payload.student) {
        const s = payload.student || {};
        await db.query(
          `INSERT INTO student_profiles (student_id, address, email, mobile, phone)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             address=VALUES(address),
             email=VALUES(email),
             mobile=VALUES(mobile),
             phone=VALUES(phone)`,
          [
            studentId,
            (s.address || "").slice(0, 255),
            (s.email || "").slice(0, 255),
            (s.mobile || "").slice(0, 50),
            (s.phone || "").slice(0, 50),
          ]
        );
        updated++;
      }

      // 2) Supervisor profile (αν υπάρχει supervisor + payload.supervisor)
      if (supervisorId && payload.supervisor) {
        const p = payload.supervisor || {};
        await db.query(
          `INSERT INTO instructor_profiles (instructor_id, full_name, email, mobile, phone, office)
           VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             full_name=VALUES(full_name),
             email=VALUES(email),
             mobile=VALUES(mobile),
             phone=VALUES(phone),
             office=VALUES(office)`,
          [
            supervisorId,
            (p.full_name || "").slice(0, 255),
            (p.email || "").slice(0, 255),
            (p.mobile || "").slice(0, 50),
            (p.phone || "").slice(0, 50),
            (p.office || "").slice(0, 255),
          ]
        );
        updated++;
      }

      // 3) Committee members (optional)
      if (Array.isArray(payload.committee)) {
        for (const cm of payload.committee) {
          let cmId = Number(cm.instructor_id || cm.instructorId || 0);

          if (!cmId && cm.username) {
            const [uRows] = await db.query(
              "SELECT id FROM users WHERE username=? AND role='INSTRUCTOR' LIMIT 1",
              [cm.username]
            );
            if (uRows.length) cmId = uRows[0].id;
          }
          if (!cmId) continue;

          await db.query(
            `INSERT INTO instructor_profiles (instructor_id, full_name, email, mobile, phone, office)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               full_name=VALUES(full_name),
               email=VALUES(email),
               mobile=VALUES(mobile),
               phone=VALUES(phone),
               office=VALUES(office)`,
            [
              cmId,
              (cm.full_name || "").slice(0, 255),
              (cm.email || "").slice(0, 255),
              (cm.mobile || "").slice(0, 50),
              (cm.phone || "").slice(0, 50),
              (cm.office || "").slice(0, 255),
            ]
          );
          updated++;
        }
      }

      return res.json({ ok: true, updated });
    } catch (e) {
      console.error(e);
      return res.status(500).json({ ok: false, message: "Server error" });
    }
  }
);




// -------------------- STUDENT PROFILES --------------------
app.get("/api/student/profile", requireRole("STUDENT"), async (req, res) => {
  try {
    const studentId = req.session.user.id;

    const [rows] = await db.query(
      "SELECT address, email, mobile, phone FROM student_profiles WHERE student_id=?",
      [studentId]
    );

    if (rows.length === 0) {
      // αν δεν υπάρχει ακόμα, γύρνα κενά
      return res.json({
        ok: true,
        profile: { address: "", email: "", mobile: "", phone: "" },
      });
    }

    return res.json({ ok: true, profile: rows[0] });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, message: "Server error" });
  }
});



app.post("/api/student/profile", requireRole("STUDENT"), async (req, res) => {
  try {
    const studentId = req.session.user.id;
    const { address, email, mobile, phone } = req.body;

    // απλό validation
    const safeEmail = (email || "").trim();
    if (safeEmail && !safeEmail.includes("@")) {
      return res.status(400).json({ ok: false, message: "Invalid email" });
    }

    await db.query(
      `INSERT INTO student_profiles (student_id, address, email, mobile, phone)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         address=VALUES(address),
         email=VALUES(email),
         mobile=VALUES(mobile),
         phone=VALUES(phone)`,
      [studentId, address || "", safeEmail, mobile || "", phone || ""]
    );

    return res.json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ ok: false, message: "Server error" });
  }
});



//----- Endpoints για upload PDF / add URL-----
app.post(
  "/api/thesis/materials/pdf",
  requireRole("STUDENT"),
  upload.single("pdf"),
  async (req, res) => {
    try {
      const studentId = req.session.user.id;
      if (!req.file) {
        return res.status(400).json({ ok: false, message: "PDF required" });
      }

      // Βρες τη διπλωματική ΜΟΝΟ αν είναι UNDER_REVIEW
      const [tRows] = await db.query(
        `SELECT id, status
         FROM topics
         WHERE reserved_student_id=?
           AND status='UNDER_REVIEW'
         ORDER BY reserved_at DESC
         LIMIT 1`,
        [studentId]
      );

      if (tRows.length === 0) {
        return res.status(400).json({
          ok: false,
          message: "You can upload materials only when thesis is UNDER_REVIEW",
        });
      }

      const topicId = tRows[0].id;

      await db.query(
        `INSERT INTO thesis_materials (topic_id, student_id, kind, title, pdf_filename)
         VALUES (?, ?, 'PDF', ?, ?)`,
        [
          topicId,
          studentId,
          (req.body.title || req.file.originalname || "PDF").slice(0, 255),
          req.file.filename,
        ]
      );

      res.json({ ok: true });
    } catch (e) {
      console.error(e);
      res.status(500).json({ ok: false, message: "Server error" });
    }
  }
);




app.post("/api/thesis/materials/url", requireRole("STUDENT"), async (req, res) => {
  try {
    const studentId = req.session.user.id;
    const { title, url } = req.body;

    if (!url || typeof url !== "string") {
      return res.status(400).json({ ok: false, message: "url required" });
    }

    const [tRows] = await db.query(
      `SELECT id
       FROM topics
       WHERE reserved_student_id=?
         AND status='UNDER_REVIEW'
       ORDER BY reserved_at DESC
       LIMIT 1`,
      [studentId]
    );

    if (tRows.length === 0) {
      return res.status(400).json({
        ok: false,
        message: "You can add links only when thesis is UNDER_REVIEW",
      });
    }

    const topicId = tRows[0].id;

    await db.query(
      `INSERT INTO thesis_materials (topic_id, student_id, kind, title, url)
       VALUES (?, ?, 'URL', ?, ?)`,
      [topicId, studentId, (title || "").slice(0, 255), url]
    );

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});



app.get("/api/thesis/materials", requireRole("STUDENT"), async (req, res) => {
  try {
    const studentId = req.session.user.id;

    const [tRows] = await db.query(
      `SELECT id
       FROM topics
       WHERE reserved_student_id=?
       ORDER BY reserved_at DESC
       LIMIT 1`,
      [studentId]
    );

    if (tRows.length === 0) return res.json({ ok: true, materials: [] });

    const topicId = tRows[0].id;

    const [rows] = await db.query(
      `SELECT id, kind, title, url, pdf_filename, uploaded_at
       FROM thesis_materials
       WHERE topic_id=? AND student_id=?
       ORDER BY id DESC`,
      [topicId, studentId]
    );

    res.json({ ok: true, materials: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});





app.get("/api/topics/:id/materials", requireRole("INSTRUCTOR"), async (req, res) => {
  try {
    const instructorId = req.session.user.id;
    const topicId = Number(req.params.id);

    const can = await instructorCanViewTopic(instructorId, topicId);
    if (!can) return res.status(403).json({ ok: false, message: "Forbidden" });

    const [rows] = await db.query(
      `SELECT m.id, m.kind, m.title, m.url, m.pdf_filename, m.uploaded_at,
              s.username AS student
       FROM thesis_materials m
       JOIN users s ON s.id = m.student_id
       WHERE m.topic_id=?
       ORDER BY m.id DESC`,
      [topicId]
    );

    res.json({ ok: true, materials: rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});


// ----------- SET UNDER REVIEW (SUPERVISOR) -----------
app.post("/api/topics/:id/under-review", requireRole("INSTRUCTOR"), async (req, res) => {
  try {
    const topicId = Number(req.params.id);
    const instructorId = req.session.user.id;

    // πρέπει να είναι ACTIVE και ο instructor να είναι ο επιβλέπων
    const [rows] = await db.query(
      `SELECT status
       FROM topics
       WHERE id=? AND instructor_id=?`,
      [topicId, instructorId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        ok: false,
        message: "Topic not found or not supervisor",
      });
    }

    if (rows[0].status !== "ACTIVE") {
      return res.status(400).json({
        ok: false,
        message: "Only ACTIVE theses can be set UNDER_REVIEW",
      });
    }

    await db.query("UPDATE topics SET status='UNDER_REVIEW' WHERE id=?", [topicId]);

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, message: "Server error" });
  }
});


//---ENABLE GRADING---
app.post("/api/topics/:id/enable-grading", requireRole("INSTRUCTOR"), async (req, res) => {
  const topicId = Number(req.params.id);
  const userId = req.session.user.id;

  // Μόνο supervisor
  const [[t]] = await db.query("SELECT id, instructor_id, status, grading_enabled FROM topics WHERE id=?", [topicId]);
  if (!t) return res.status(404).json({ ok: false, message: "Topic not found" });
  if (t.instructor_id !== userId) return res.status(403).json({ ok: false, message: "Forbidden" });

  // (Προαιρετικό) επιτρέπεται μόνο σε ACTIVE/UNDER_REVIEW
  if (!["ACTIVE", "UNDER_REVIEW"].includes(t.status)) {
    return res.json({ ok: false, message: "Grading allowed only in ACTIVE/UNDER_REVIEW" });
  }

  if (t.grading_enabled) return res.json({ ok: true, already: true });

  await db.query(
    "UPDATE topics SET grading_enabled=1, grading_enabled_at=NOW() WHERE id=?",
    [topicId]
  );

  return res.json({ ok: true });
});





//----Πάρε κατάσταση grading + βαθμούς---
app.get("/api/topics/:id/grading", requireRole("INSTRUCTOR"), async (req, res) => {
  const topicId = Number(req.params.id);
  const userId = req.session.user.id;

  const access = await canGradeTopic(db, topicId, userId);
  if (!access.ok) return res.status(access.status).json({ ok: false, message: access.message });

  const [[topic]] = await db.query(
    "SELECT status, grading_enabled, grading_enabled_at FROM topics WHERE id=?",
    [topicId]
  );

  const [allGrades] = await db.query(
    `SELECT g.total, g.criteria_json, g.submitted_at, g.updated_at, u.username AS grader
     FROM topic_grades g
     JOIN users u ON u.id = g.grader_id
     WHERE g.topic_id=?
     ORDER BY u.username ASC`,
    [topicId]
  );

  const [mine] = await db.query(
    `SELECT total, criteria_json, submitted_at, updated_at
     FROM topic_grades
     WHERE topic_id=? AND grader_id=?`,
    [topicId, userId]
  );

  return res.json({
    ok: true,
    status: topic.status,
    locked: topic.status === "COMPLETED",
    grading_enabled: !!topic.grading_enabled,
    grading_enabled_at: topic.grading_enabled_at,
    criteria: GRADE_CRITERIA,
    myGrade: mine[0] || null,
    allGrades,
    isSupervisor: access.isSupervisor,
  });
});



//------Υποβολή βαθμού------
app.post("/api/topics/:id/grade", requireRole("INSTRUCTOR"), async (req, res) => {
  const topicId = Number(req.params.id);
  const userId = req.session.user.id;
  const criteria = req.body?.criteria;

  if (await forbidIfCompleted(topicId, res)) return;

  const access = await canGradeTopic(db, topicId, userId);
  if (!access.ok) return res.status(access.status).json({ ok: false, message: access.message });

  const [[topic]] = await db.query("SELECT grading_enabled FROM topics WHERE id=?", [topicId]);
  if (!topic?.grading_enabled) {
    return res.json({ ok: false, message: "Grading not enabled yet by supervisor" });
  }

  if (!criteria || typeof criteria !== "object") {
    return res.json({ ok: false, message: "Invalid criteria payload" });
  }

 let total = 0;
 for (const c of GRADE_CRITERIA) {
  const v = Number(criteria[c.key]);
  if (!Number.isFinite(v) || v < 0 || v > c.max) {
    return res.json({ ok: false, message: `Invalid value for ${c.key} (0-${c.max})` });
  }
  total += v * (c.weight ?? 0);
 }

// (προαιρετικό) στρογγυλοποίηση σε 2 δεκαδικά
  total = Math.round(total * 100) / 100;

  await db.query(
    `INSERT INTO topic_grades (topic_id, grader_id, criteria_json, total)
     VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE
       criteria_json=VALUES(criteria_json),
       total=VALUES(total),
       updated_at=NOW()`,
    [topicId, userId, JSON.stringify(criteria), total]
  );

  return res.json({ ok: true, total });
});

//-------public route gia parousiaseis-----
app.get("/api/public/presentations", async (req, res) => {
  // format
  const format = (req.query.format || "json").toString().toLowerCase();

  // time range (defaults: σήμερα -> +30 ημέρες)
  const from = parseISODateOnly(req.query.from) || null;
  const to = parseISODateOnly(req.query.to) || null;

  // Αν δεν δώσει range: default window 30 days
  // (MySQL: DATE_ADD(CURDATE(), INTERVAL 30 DAY))
  const where = [];
  const params = [];

  if (from) {
    where.push("p.presentation_at >= CONCAT(?, ' 00:00:00')");
    params.push(from);
  } else {
    where.push("p.presentation_at >= NOW()");
  }

  if (to) {
    where.push("p.presentation_at <= CONCAT(?, ' 23:59:59')");
    params.push(to);
  } else {
    where.push("p.presentation_at <= DATE_ADD(NOW(), INTERVAL 30 DAY)");
  }

  const sql = `
    SELECT
      p.id AS presentation_id,
      p.presentation_at,
      p.location,
      p.notes,
      t.id AS topic_id,
      t.title,
      t.summary,
      sup.username AS supervisor,
      stu.username AS student
    FROM presentations p
    JOIN topics t ON t.id = p.topic_id
    LEFT JOIN users sup ON sup.id = t.instructor_id
    LEFT JOIN users stu ON stu.id = t.reserved_student_id
    WHERE ${where.join(" AND ")}
    ORDER BY p.presentation_at ASC
  `;

  const [rows] = await db.query(sql, params);

  if (format === "xml") {
    // RSS 2.0
    res.set("Content-Type", "application/rss+xml; charset=utf-8");

    const items = rows
      .map((r) => {
        const title = `${r.title} — Παρουσίαση`;
        const descr =
          `Φοιτητής: ${r.student || "-"} | ` +
          `Επιβλέπων: ${r.supervisor || "-"} | ` +
          `Τοποθεσία: ${r.location || "-"}\n` +
          `${r.notes || ""}\n` +
          `${r.summary || ""}`;

        // pubDate: RFC-822 (RSS), use JS Date
        const d = new Date(r.presentation_at);
        const pubDate = isNaN(d.getTime()) ? "" : d.toUTCString();

        return `
<item>
  <guid isPermaLink="false">presentation-${escXml(r.presentation_id)}</guid>
  <title>${escXml(title)}</title>
  <description>${escXml(descr)}</description>
  <pubDate>${escXml(pubDate)}</pubDate>
</item>`;
      })
      .join("\n");

    const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>Ανακοινώσεις Παρουσίασης Διπλωματικών</title>
  <description>Πρόγραμμα παρουσιάσεων διπλωματικών</description>
  <link>/</link>
  ${items}
</channel>
</rss>`;

    return res.send(rss);
  }

  // JSON Feed 1.1 (default)
  res.set("Content-Type", "application/feed+json; charset=utf-8");

  const feed = {
    version: "https://jsonfeed.org/version/1.1",
    title: "Ανακοινώσεις Παρουσίασης Διπλωματικών",
    home_page_url: "/",
    feed_url: "/api/public/presentations?format=json",
    items: rows.map((r) => {
      const dt = new Date(r.presentation_at);
      const date_published = isNaN(dt.getTime()) ? null : dt.toISOString();

      const content_text = [
        `Φοιτητής: ${r.student || "-"}`,
        `Επιβλέπων: ${r.supervisor || "-"}`,
        `Ημερομηνία/Ώρα: ${r.presentation_at}`,
        `Τοποθεσία: ${r.location || "-"}`,
        r.notes ? `Σχόλια: ${r.notes}` : null,
        r.summary ? `Σύνοψη: ${r.summary}` : null,
      ].filter(Boolean).join("\n");

      return {
        id: `presentation-${r.presentation_id}`,
        title: `${r.title} — Παρουσίαση`,
        date_published,
        content_text,
        // προαιρετικά extra fields:
        _topic_id: r.topic_id,
        _presentation_at: r.presentation_at,
        _location: r.location,
      };
    }),
  };

  return res.json(feed);
});


app.post("/api/topics/:id/complete", requireRole("SECRETARIAT"), async (req, res) => {
  try {
    const topicId = Number(req.params.id);

    // 1) Πάρε topic + supervisor
    const [[t]] = await db.query(
      "SELECT id, status, instructor_id, grading_enabled FROM topics WHERE id=?",
      [topicId]
    );
    if (!t) return res.status(404).json({ ok: false, message: "Topic not found" });

    // (προαιρετικό) επιτρέπουμε complete μόνο από ACTIVE/UNDER_REVIEW
    if (!["ACTIVE", "UNDER_REVIEW"].includes(t.status)) {
      return res.json({ ok: false, message: "Can complete only ACTIVE/UNDER_REVIEW topics" });
    }

    if (!t.grading_enabled) {
      return res.json({ ok: false, message: "Cannot complete: grading is not enabled" });
    }

    // 2) Πόσα μέλη τριμελούς έχουν ACCEPTED (εκτός supervisor)
    const [[acc]] = await db.query(
      `SELECT COUNT(*) AS cnt
       FROM committee_invitations
       WHERE topic_id=? AND status='ACCEPTED'`,
      [topicId]
    );

    // expected graders = supervisor + accepted committee members
    const expectedGraders = 1 + Number(acc?.cnt || 0);

    // 3) Πόσοι έχουν υποβάλει grade (distinct graders)
    const [[g]] = await db.query(
      `SELECT COUNT(DISTINCT grader_id) AS cnt
       FROM topic_grades
       WHERE topic_id=?`,
      [topicId]
    );

    const haveGraders = Number(g?.cnt || 0);

    if (haveGraders < expectedGraders) {
      return res.json({
        ok: false,
        message: `Cannot complete: missing grades (${haveGraders}/${expectedGraders})`,
      });
    }

    // 4) Mark completed
    await db.query(
      "UPDATE topics SET status='COMPLETED', completed_at=NOW() WHERE id=?",
      [topicId]
    );

    return res.json({ ok: true });
  } catch (err) {
    console.error("COMPLETE TOPIC ERROR:", err);
    return res.status(500).json({ ok: false, message: "Server error" });
  }
});



// -------------------- START SERVER --------------------
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("Server running on http://localhost:" + PORT);
});
