// public/js/instructor.js

const form = document.getElementById("topicForm");
const msg = document.getElementById("msg");
const ul = document.getElementById("topics");



let completionChartObj = null;
let gradeChartObj = null;
let countChartObj = null;


// Invitations received list (instructor as potential committee member)
const receivedUl = document.getElementById("receivedInv");

// ---------- Small helpers ----------
function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
function escapeAttr(str) {
  // safe-ish for attributes (URLs/filenames)
  return String(str || "").replaceAll('"', "%22").replaceAll("'", "%27");
}




function fmtDateTime(x) {
  if (!x) return "-";
  const d = new Date(x);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleString("el-GR");
}

async function authGuard() {
  try {
    const res = await fetch("/api/me", { cache: "no-store" });
    if (res.status === 401) {
      window.location.replace("/login.html");
      return false;
    }
    return true;
  } catch {
    window.location.replace("/login.html");
    return false;
  }
}

// Πιάνει BFCache (back/forward)
window.addEventListener("pageshow", async (e) => {
  const ok = await authGuard();
  if (!ok) return;

  if (e.persisted) {
    // ξαναφόρτωσε όλα τα instructor δεδομένα
    if (typeof loadReceivedInvitations === "function") await loadReceivedInvitations();
    if (typeof loadMyTopics === "function") await loadMyTopics();
  }
});

// Extra safety όταν γυρίζει το tab στο foreground
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible") {
    await authGuard();
  }
});


// ---------- TOPICS (Supervisor view) ----------
async function loadMyTopics() {
  const res = await fetch("/api/my-topics");
  if (res.status === 401) return (window.location.href = "/login.html");
  if (res.status === 403) return (document.body.innerHTML = "Forbidden");

  const data = await res.json();
  ul.innerHTML = "";

  (data.topics || []).forEach((t) => {
    const li = document.createElement("li");

    const pdfLink = t.pdf_filename
      ? ` <a href="/uploads/${escapeAttr(t.pdf_filename)}" target="_blank">PDF</a>`
      : "";

    const reservedInfo =
      t.status === "RESERVED"
        ? `<br/><em>Reserved for: ${escapeHtml(t.reserved_student || "-")}</em>`
        : "";

    const actions =
      t.status === "OPEN"
        ? `<button class="assignBtn" data-id="${t.id}">Assign</button>`
        : t.status === "RESERVED"
        ? `<button class="undoBtn" data-id="${t.id}">Undo</button>`
        : t.status === "ACTIVE"
        ? `<button class="reviewBtn" data-id="${t.id}">Set UNDER REVIEW</button>`
        : "";

    // Materials button (useful for ACTIVE/UNDER_REVIEW where student may have uploaded)
    const matBtn =
      t.status === "UNDER_REVIEW" || t.status === "ACTIVE"
        ? `<button class="matBtn" data-id="${t.id}">Materials</button>
           <div class="matBox" id="matBox-${t.id}" data-open="0" style="margin-top:8px;"></div>`
        : "";


    const activeInfo =
      (t.status === "ACTIVE" || t.status === "UNDER_REVIEW")
      ? `<br/><span class="mono-small text-muted"><em>ACTIVE από: ${escapeHtml(fmtDateTime(t.active_at))}</em></span>`
      : "";



    const enableGradeBtn =
     (t.status === "ACTIVE" || t.status === "UNDER_REVIEW") && !t.grading_enabled
     ? `<button class="enableGradeBtn" data-id="${t.id}">Enable grading</button>`
     : "";

    const gradeStatus =
     (t.status === "ACTIVE" || t.status === "UNDER_REVIEW")
     ? `<div class="mono-small text-muted">
         <em>Grading: ${t.grading_enabled ? "ENABLED" : "DISABLED"}${t.grading_enabled_at ? ` (από ${escapeHtml(fmtDateTime(t.grading_enabled_at))})` : ""}</em>
       </div>`
      : "";



    const gradesBtn =
     (t.status === "ACTIVE" || t.status === "UNDER_REVIEW")
     ? `<button class="gradesBtn" data-id="${t.id}">Grades</button>
       <div class="gradeBox" id="gradeBox-${t.id}" data-open="0" style="margin-top:8px;"></div>`
     : "";

    li.innerHTML = `
      <strong>${escapeHtml(t.title)}</strong> [${escapeHtml(t.status)}]${pdfLink}
      <br/>${escapeHtml(t.summary || "")}
      ${activeInfo}
      ${reservedInfo}
      <br/>
      <button class="editBtn" data-id="${t.id}">Edit</button>
      ${actions}
      ${enableGradeBtn}
      ${gradesBtn}
      ${matBtn}
      <hr/>
    `;

    ul.appendChild(li);
  });

  // Edit handlers
  document.querySelectorAll(".editBtn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      await openEdit(id);
    });
  });



  document.querySelectorAll(".enableGradeBtn").forEach((btn) => {
    btn.addEventListener("click", async () => {
    const id = btn.getAttribute("data-id");
    const res = await fetch(`/api/topics/${id}/enable-grading`, { method: "POST" });
    const data = await res.json();
    if (!data.ok) return alert(data.message || "Error");
    alert("✅ Grading enabled");
    loadMyTopics();
   });
  });

  document.querySelectorAll(".gradesBtn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      await toggleGrades(id);
    });
  });

  // Assign handlers
  document.querySelectorAll(".assignBtn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      await reserveTopic(id);
    });
  });

  // Undo handlers
  document.querySelectorAll(".undoBtn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      await unreserveTopic(id);
    });
  });

  // UNDER REVIEW handlers
  document.querySelectorAll(".reviewBtn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");

      if (!confirm("Θέλεις να θέσεις τη διπλωματική ΥΠΟ ΕΞΕΤΑΣΗ;")) return;

      const res2 = await fetch(`/api/topics/${id}/under-review`, { method: "POST" });
      const data2 = await res2.json();

      if (!data2.ok) {
        alert(data2.message || "Error");
        return;
      }

      alert("✅ Η διπλωματική τέθηκε ΥΠΟ ΕΞΕΤΑΣΗ");
      loadMyTopics();
    });
  });

  // Materials handlers (supervisor view)
  document.querySelectorAll(".matBtn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-id");
      await toggleMaterials(id);
    });
  });
}

async function toggleMaterials(topicId) {
  const box = document.getElementById(`matBox-${topicId}`);
  if (!box) return;

  // toggle close
  if (box.getAttribute("data-open") === "1") {
    box.innerHTML = "";
    box.setAttribute("data-open", "0");
    return;
  }

  box.setAttribute("data-open", "1");
  box.innerHTML = "Φόρτωση...";

  const res = await fetch(`/api/topics/${topicId}/materials`);
  const data = await res.json();

  if (!data.ok) {
    box.innerHTML = `<div style="color:#b00020;">${escapeHtml(data.message || "Error")}</div>`;
    return;
  }

  const list = data.materials || [];
  if (list.length === 0) {
    box.innerHTML = `<div style="color:#666;">Δεν υπάρχει υλικό ακόμα.</div>`;
    return;
  }

  box.innerHTML = list
    .map((m) => {
      if (m.kind === "PDF") {
        return `📄 <strong>${escapeHtml(m.title || "PDF")}</strong>
                <a target="_blank" href="/uploads/${escapeAttr(m.pdf_filename)}">Open</a>`;
      }
      return `🔗 <strong>${escapeHtml(m.title || "Link")}</strong>
              <a target="_blank" href="${escapeAttr(m.url)}">Open</a>`;
    })
    .join("<br/>");
}

// ---------- Create topic (with optional PDF) ----------
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  msg.textContent = "";

  const fd = new FormData(form);
  const res = await fetch("/api/topics", { method: "POST", body: fd });

  const data = await res.json();
  if (!data.ok) {
    msg.textContent = data.message || "Error";
    return;
  }

  msg.textContent = "✅ Το θέμα αποθηκεύτηκε!";
  form.reset();
  loadMyTopics();
});

// ---------- Edit topic ----------
async function openEdit(id) {
  const res = await fetch(`/api/topics/${id}`);
  const data = await res.json();

  if (!data.ok) {
    alert(data.message || "Error");
    return;
  }

  const newTitle = prompt("Νέος τίτλος:", data.topic.title);
  if (newTitle === null) return;

  const newSummary = prompt("Νέα σύνοψη:", data.topic.summary || "");
  if (newSummary === null) return;

  const res2 = await fetch(`/api/topics/${id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: newTitle, summary: newSummary }),
  });

  const data2 = await res2.json();
  if (!data2.ok) {
    alert(data2.message || "Update failed");
    return;
  }

  alert("✅ Updated!");
  loadMyTopics();
}

// ---------- Reserve topic for a student (by username) ----------
async function reserveTopic(topicId) {
  const studentUsername = prompt("Γράψε username φοιτητή (π.χ. student1):");
  if (!studentUsername) return;

  const res = await fetch(`/api/topics/${topicId}/reserve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ studentUsername }),
  });

  const data = await res.json();
  if (!data.ok) {
    alert(data.message || "Reserve failed");
    return;
  }

  alert("✅ Reserved!");
  loadMyTopics();
}

// ---------- Undo reserve ----------
async function unreserveTopic(topicId) {
  const res = await fetch(`/api/topics/${topicId}/unreserve`, { method: "POST" });

  const data = await res.json();
  if (!data.ok) {
    alert(data.message || "Undo failed");
    return;
  }

  alert("✅ Back to OPEN!");
  loadMyTopics();
}

// ---------- Logout ----------
document.getElementById("logoutBtn").addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  window.location.replace("/login.html");

});

// ---------- Invitations received (committee) ----------
async function loadReceivedInvitations() {
  const res = await fetch("/api/invitations/received");
  const data = await res.json();

  receivedUl.innerHTML = "";

  (data.invitations || []).forEach((inv) => {
    const li = document.createElement("li");

    // PENDING -> Accept/Reject
    if (inv.status === "PENDING") {
      li.innerHTML = `
        <strong>${escapeHtml(inv.topic_title)}</strong> - from ${escapeHtml(inv.student)}
        <button class="accBtn" data-id="${inv.id}">Accept</button>
        <button class="rejBtn" data-id="${inv.id}">Reject</button>
      `;
    }
    // ACCEPTED -> View Materials
    else if (inv.status === "ACCEPTED") {
      li.innerHTML = `
        <strong>${escapeHtml(inv.topic_title)}</strong> - from ${escapeHtml(inv.student)} -> ${escapeHtml(inv.status)}
        <button class="invMatBtn" data-topic="${inv.topic_id}">View Materials</button>
        <button class="invGradeBtn" data-topic="${inv.topic_id}">Grade</button>
        <div id="gradeBox-${inv.topic_id}" data-open="0" style="margin-top:6px;"></div>

        <div id="invMatBox-${inv.topic_id}" data-open="0" style="margin-top:6px;"></div>
      `;
    }
    // REJECTED/others
    else {
      li.textContent = `${inv.topic_title} - from ${inv.student} -> ${inv.status}`;
    }

    receivedUl.appendChild(li);
  });




  document.querySelectorAll(".invGradeBtn").forEach((b) => {
    b.addEventListener("click", async () => {
      const topicId = b.getAttribute("data-topic");
      await toggleGrades(topicId);
    });
  });

  // Accept handlers
  document.querySelectorAll(".accBtn").forEach((b) => {
    b.addEventListener("click", async () => {
      const id = b.getAttribute("data-id");
      await respondInvite(id, "ACCEPT");
    });
  });

  // Reject handlers
  document.querySelectorAll(".rejBtn").forEach((b) => {
    b.addEventListener("click", async () => {
      const id = b.getAttribute("data-id");
      await respondInvite(id, "REJECT");
    });
  });

  // Materials handlers (committee view)
  document.querySelectorAll(".invMatBtn").forEach((b) => {
    b.addEventListener("click", async () => {
      const topicId = b.getAttribute("data-topic");
      await toggleInvitationMaterials(topicId);
    });
  });
}

async function toggleInvitationMaterials(topicId) {
  const box = document.getElementById(`invMatBox-${topicId}`);
  if (!box) return;

  if (box.getAttribute("data-open") === "1") {
    box.innerHTML = "";
    box.setAttribute("data-open", "0");
    return;
  }

  box.setAttribute("data-open", "1");
  box.innerHTML = "Φόρτωση...";

  const res = await fetch(`/api/topics/${topicId}/materials`);
  const data = await res.json();

  if (!data.ok) {
    box.innerHTML = `<div style="color:#b00020;">${escapeHtml(data.message || "Error")}</div>`;
    return;
  }

  const list = data.materials || [];
  if (list.length === 0) {
    box.innerHTML = `<div style="color:#666;">Δεν υπάρχει υλικό ακόμα.</div>`;
    return;
  }

  box.innerHTML = list
    .map((m) => {
      if (m.kind === "PDF") {
        return `📄 <strong>${escapeHtml(m.title || "PDF")}</strong>
                <a target="_blank" href="/uploads/${escapeAttr(m.pdf_filename)}">Open</a>`;
      }
      return `🔗 <strong>${escapeHtml(m.title || "Link")}</strong>
              <a target="_blank" href="${escapeAttr(m.url)}">Open</a>`;
    })
    .join("<br/>");
}

async function respondInvite(id, action) {
  const res = await fetch(`/api/invitations/${id}/respond`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  });

  const data = await res.json();
  if (!data.ok) alert(data.message || "Error");
  loadReceivedInvitations();
}


//-----toggleGrades(topicId)----

async function toggleGrades(topicId) {
  const box = document.getElementById(`gradeBox-${topicId}`);
  if (!box) return;

  if (box.getAttribute("data-open") === "1") {
    box.innerHTML = "";
    box.setAttribute("data-open", "0");
    return;
  }

  box.setAttribute("data-open", "1");
  box.innerHTML = "Φόρτωση...";

  const res = await fetch(`/api/topics/${topicId}/grading`);
  const data = await res.json();

  if (!data.ok) {
    box.innerHTML = `<div style="color:#b00020;">${escapeHtml(data.message || "Error")}</div>`;
    return;
  }


  if (data.locked) {
    box.innerHTML = `
      <div class="mono-small text-muted">
        🔒 Η διπλωματική είναι COMPLETED.<br/>
        Οι βαθμοί έχουν οριστικοποιηθεί και δεν μπορούν να αλλάξουν.
      </div>
    `;
    return;
  }




  if (!data.grading_enabled) {
    box.innerHTML = `<div class="mono-small text-muted">⛔ Το grading δεν έχει ενεργοποιηθεί από τον επιβλέποντα ακόμα.</div>`;
    return;
  }

  // build form
  const crit = data.criteria || [];
  let my = {};
  if (data.myGrade && data.myGrade.criteria_json) {
    try { my = JSON.parse(data.myGrade.criteria_json); } catch {}
  }

  const formRows = crit.map((c) => {
    const val = (my[c.key] ?? "");
    return `
      <div class="d-flex align-items-center gap-2" style="margin:6px 0;">
        <div style="width:220px;">${escapeHtml(c.label)} (0-${c.max})</div>
        <input class="gradeInp" data-key="${escapeHtml(c.key)}" type="number" min="0" max="${c.max}" value="${escapeHtml(val)}" style="width:120px; padding:6px;" />
      </div>
    `;
  }).join("");

  const others = (data.allGrades || [])
    .map((g) => {
      return `<li>${escapeHtml(g.grader)}: <strong>${escapeHtml(g.total)}</strong></li>`;
    })
    .join("");

  box.innerHTML = `
    <div class="border rounded p-2" style="background:#fafafa;">
      <div class="fw-semibold mb-2">Ο βαθμός μου (ανά κριτήριο)</div>
      ${formRows}
      <button class="saveGradeBtn" data-id="${topicId}" style="margin-top:10px;">Save grade</button>
      <div class="mono-small text-muted" style="margin-top:6px;">
        ${data.myGrade ? `Τελευταία υποβολή: ${escapeHtml(fmtDateTime(data.myGrade.updated_at || data.myGrade.submitted_at))}` : "Δεν έχεις υποβάλει ακόμα."}
      </div>

      <hr/>
      <div class="fw-semibold mb-1">Βαθμοί τριμελούς</div>
      <ul style="margin:0; padding-left:18px;">
        ${others || "<li class='text-muted'>Δεν υπάρχουν ακόμα βαθμοί.</li>"}
      </ul>
    </div>
  `;

  // wire save
  const saveBtn = box.querySelector(".saveGradeBtn");
  saveBtn.addEventListener("click", async () => {
    const inputs = box.querySelectorAll(".gradeInp");
    const criteriaPayload = {};
    inputs.forEach((inp) => {
      criteriaPayload[inp.getAttribute("data-key")] = Number(inp.value);
    });

    const r2 = await fetch(`/api/topics/${topicId}/grade`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ criteria: criteriaPayload }),
    });
    const d2 = await r2.json();
    if (!d2.ok) return alert(d2.message || "Error");

    alert(`✅ Saved (total: ${d2.total})`);
    // refresh
    await toggleGrades(topicId); // close
    await toggleGrades(topicId); // open again refreshed
  });
}




//----LOAD STATS----


async function loadStats() {
  const msg = document.getElementById("statsMsg");
  const completionCanvas = document.getElementById("completionChart");
  const gradeCanvas = document.getElementById("gradeChart");
  const countCanvas = document.getElementById("countChart");

  if (!completionCanvas || !gradeCanvas || !countCanvas) return;

  if (msg) msg.textContent = "Φόρτωση στατιστικών...";

  const res = await fetch("/api/instructor/stats", { cache: "no-store" });
  if (res.status === 401) return (window.location.href = "/login.html");
  if (!res.ok) {
    if (msg) msg.textContent = `Σφάλμα φόρτωσης (${res.status}).`;
    return;
  }

  const data = await res.json();
  if (!data.ok) {
    if (msg) msg.textContent = data.message || "Σφάλμα.";
    return;
  }

  const labels = ["Επιβλέπων", "Μέλος τριμελούς"];

  const avgDays = [
    data.supervised.avg_completion_days ?? 0,
    data.committee.avg_completion_days ?? 0,
  ];

  const avgGrade = [
    data.supervised.avg_grade ?? 0,
    data.committee.avg_grade ?? 0,
  ];

  const counts = [
    data.supervised.count ?? 0,
    data.committee.count ?? 0,
  ];

  // destroy previous charts (αν ξανακαλέσεις loadStats)
  if (completionChartObj) completionChartObj.destroy();
  if (gradeChartObj) gradeChartObj.destroy();
  if (countChartObj) countChartObj.destroy();

  completionChartObj = new Chart(completionCanvas, {
    type: "bar",
    data: { labels, datasets: [{ label: "Ημέρες", data: avgDays }] },
    options: { responsive: true },
  });

  gradeChartObj = new Chart(gradeCanvas, {
    type: "bar",
    data: { labels, datasets: [{ label: "Βαθμός", data: avgGrade }] },
    options: { responsive: true },
  });

  countChartObj = new Chart(countCanvas, {
    type: "bar",
    data: { labels, datasets: [{ label: "Πλήθος", data: counts }] },
    options: { responsive: true },
  });

  if (msg) msg.textContent = "";
}

// ---------- initial load ----------
(async () => {
  const ok = await authGuard();
  if (!ok) return;

  await loadReceivedInvitations();
  await loadMyTopics();
  await loadStats();
})();
