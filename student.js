// public/js/student.js

// Thesis
const box = document.getElementById("box");
const thesisBadge = document.getElementById("thesisBadge");

// Invites
const inviteArea = document.getElementById("inviteArea");
const sel = document.getElementById("instructorSelect");
const inviteBtn = document.getElementById("inviteBtn");
const inviteMsg = document.getElementById("inviteMsg");
const invList = document.getElementById("invList");

// Profile
const profileForm = document.getElementById("profileForm");
const profileMsg = document.getElementById("profileMsg");
const addressEl = document.getElementById("address");
const emailEl = document.getElementById("email");
const mobileEl = document.getElementById("mobile");
const phoneEl = document.getElementById("phone");

// Logout
const logoutBtn = document.getElementById("logoutBtn");
//arxeia mathiti
const pdfForm = document.getElementById("pdfForm");
const urlForm = document.getElementById("urlForm");
const matMsg = document.getElementById("matMsg");
const matList = document.getElementById("matList");
const urlTitle = document.getElementById("urlTitle");
const urlValue = document.getElementById("urlValue");



function fmtDateTime(x) {
  if (!x) return "-";
  const d = new Date(x);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleString("el-GR");
}


function showMatMsg(text, ok = true) {
  if (!matMsg) return;
  matMsg.className = ok ? "small text-success mt-2" : "small text-danger mt-2";
  matMsg.textContent = text;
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
window.addEventListener("pageshow", async (e) => {
  const ok = await authGuard();
  if (!ok) return;

  // Αν γύρισες από back/forward cache
  if (e.persisted) {
    const has = await loadMyThesis();
    await loadProfile();

    if (has) {
      await loadInstructors();
      await loadMyInvitations();
      await loadMaterials();
    }
  }
});
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible") {
    await authGuard();
  }
});



async function loadMaterials() {
  if (!matList) return;

  const res = await fetch("/api/thesis/materials");
  const data = await res.json();

  matList.innerHTML = "";
  (data.materials || []).forEach((m) => {
    const li = document.createElement("li");
    li.className = "list-group-item";

    if (m.kind === "PDF") {
      li.innerHTML = `📄 <strong>${m.title || "PDF"}</strong>
        <a class="ms-2" target="_blank" href="/uploads/${m.pdf_filename}">Open</a>`;
    } else {
      li.innerHTML = `🔗 <strong>${m.title || "Link"}</strong>
        <a class="ms-2" target="_blank" href="${m.url}">Open</a>`;
    }

    matList.appendChild(li);
  });

  if ((data.materials || []).length === 0) {
    const li = document.createElement("li");
    li.className = "list-group-item text-muted";
    li.textContent = "Δεν υπάρχει υλικό ακόμα.";
    matList.appendChild(li);
  }
}

if (pdfForm) {
  pdfForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showMatMsg("");

    const fd = new FormData(pdfForm);
    const res = await fetch("/api/thesis/materials/pdf", { method: "POST", body: fd });
    const data = await res.json();

    if (!data.ok) return showMatMsg(data.message || "Upload failed", false);

    showMatMsg("✅ Ανέβηκε PDF!");
    pdfForm.reset();
    loadMaterials();
  });
}

if (urlForm) {
  urlForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showMatMsg("");

    const res = await fetch("/api/thesis/materials/url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: urlTitle.value, url: urlValue.value }),
    });

    const data = await res.json();
    if (!data.ok) return showMatMsg(data.message || "Add URL failed", false);

    showMatMsg("✅ Προστέθηκε URL!");
    urlTitle.value = "";
    urlValue.value = "";
    loadMaterials();
  });
}

function setBadge(text, variant) {
  if (!thesisBadge) return;
  thesisBadge.style.display = "inline-block";
  thesisBadge.textContent = text;

  thesisBadge.className = "badge";
  if (variant === "success") thesisBadge.classList.add("text-bg-success");
  else if (variant === "warning") thesisBadge.classList.add("text-bg-warning");
  else thesisBadge.classList.add("text-bg-secondary");
}

async function loadMyThesis() {
  const res = await fetch("/api/my-thesis");
  if (res.status === 401) return (window.location.href = "/login.html");
  if (res.status === 403) return (document.body.innerHTML = "Forbidden");

  const data = await res.json();
  if (!data.ok) {
    box.innerHTML = `<div class="text-danger">Σφάλμα server.</div>`;
    if (thesisBadge) thesisBadge.style.display = "none";
    if (inviteArea) inviteArea.style.display = "none";
    return false;
  }

  if (!data.hasThesis) {
    box.innerHTML = `
      <div class="alert alert-warning mb-0">
        Δεν έχεις ανατεθειμένη/δεσμευμένη διπλωματική αυτή τη στιγμή.
      </div>
    `;
    if (thesisBadge) thesisBadge.style.display = "none";
    if (inviteArea) inviteArea.style.display = "none";
    return false;
  }

  const t = data.thesis;

  if (t.status === "ACTIVE") setBadge("ACTIVE", "success");
  else if (t.status === "RESERVED") setBadge("RESERVED", "warning");
  else setBadge(t.status, "secondary");

  const pdfBtn = t.pdf_filename
    ? `<a class="btn btn-outline-primary btn-sm" href="/uploads/${t.pdf_filename}" target="_blank">Άνοιγμα PDF</a>`
    : `<span class="text-muted small">(Δεν υπάρχει PDF)</span>`;

  const activeInfo =
    (t.status === "ACTIVE" || t.status === "UNDER_REVIEW")
      ? `<div class="small text-muted mt-2"><strong>ACTIVE από:</strong> ${fmtDateTime(t.active_at)}</div>`
      : "";


  box.innerHTML = `
    <div class="row g-3">
      <div class="col-md-8">
        <div class="fw-semibold">Τίτλος</div>
        <div>${t.title}</div>
      </div>

      <div class="col-md-4">
        <div class="fw-semibold">Επιβλέπων</div>
        <div>${t.instructor}</div>
      </div>

      <div class="col-12">
        <div class="fw-semibold">Σύνοψη</div>
        <div class="text-muted">${t.summary || ""}</div>
      </div>

            <div class="col-12 d-flex gap-2 align-items-center">
        ${pdfBtn}
      </div>

      <div class="col-12">
        ${activeInfo}
      </div>
    </div>
  `;


  // Invites only while RESERVED (πριν γίνει ACTIVE)
  if (inviteArea) {
    inviteArea.style.display = t.status === "RESERVED" ? "block" : "none";
  }

  return true;
}

async function loadInstructors() {
  const res = await fetch("/api/instructors");
  const data = await res.json();

  sel.innerHTML = "";
  (data.instructors || []).forEach((i) => {
    const opt = document.createElement("option");
    opt.value = i.id;
    opt.textContent = i.username;
    sel.appendChild(opt);
  });
}

function badgeForInvitation(status) {
  if (status === "ACCEPTED") return `<span class="badge text-bg-success ms-2">ACCEPTED</span>`;
  if (status === "REJECTED") return `<span class="badge text-bg-danger ms-2">REJECTED</span>`;
  return `<span class="badge text-bg-warning ms-2">PENDING</span>`;
}

async function loadMyInvitations() {
  const res = await fetch("/api/my-invitations");
  const data = await res.json();

  invList.innerHTML = "";

  const list = data.invitations || [];
  if (list.length === 0) {
    const li = document.createElement("li");
    li.className = "list-group-item text-muted";
    li.textContent = "Δεν υπάρχουν προσκλήσεις ακόμα.";
    invList.appendChild(li);
    return;
  }

  list.forEach((inv) => {
    const li = document.createElement("li");
    li.className = "list-group-item d-flex justify-content-between align-items-center";
    li.innerHTML = `
      <div>
        <strong>${inv.instructor}</strong>
      </div>
      <div>
        ${badgeForInvitation(inv.status)}
      </div>
    `;
    invList.appendChild(li);
  });
}

async function loadProfile() {
  const res = await fetch("/api/student/profile");
  if (res.status === 401) return (window.location.href = "/login.html");
  if (res.status === 403) return (document.body.innerHTML = "Forbidden");

  const data = await res.json();
  if (!data.ok) {
    profileMsg.className = "small text-danger";
    profileMsg.textContent = "Σφάλμα φόρτωσης προφίλ.";
    return;
  }

  const p = data.profile || {};
  addressEl.value = p.address || "";
  emailEl.value = p.email || "";
  mobileEl.value = p.mobile || "";
  phoneEl.value = p.phone || "";
}

profileForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  profileMsg.className = "small text-muted";
  profileMsg.textContent = "Αποθήκευση...";

  const payload = {
    address: addressEl.value,
    email: emailEl.value,
    mobile: mobileEl.value,
    phone: phoneEl.value,
  };

  const res = await fetch("/api/student/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!data.ok) {
    profileMsg.className = "small text-danger";
    profileMsg.textContent = data.message || "Error";
    return;
  }

  profileMsg.className = "small text-success";
  profileMsg.textContent = "✅ Αποθηκεύτηκε!";
});

// Send invite
inviteBtn.addEventListener("click", async () => {
  inviteMsg.className = "small text-muted";
  inviteMsg.textContent = "";

  const instructorId = sel.value;

  const res = await fetch("/api/invitations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ instructorId }),
  });

  const data = await res.json();
  if (!data.ok) {
    inviteMsg.className = "small text-danger";
    inviteMsg.textContent = data.message || "Error";
    return;
  }

  inviteMsg.className = "small text-success";
  inviteMsg.textContent = "✅ Πρόσκληση στάλθηκε!";
  loadMyInvitations();
});

// Logout
logoutBtn.addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  window.location.replace("/login.html");

});

// Initial load
(async () => {
  const ok = await authGuard();
  if (!ok) return;

  const has = await loadMyThesis();
  await loadProfile();

  if (has) {
    await loadInstructors();
    await loadMyInvitations();
    await loadMaterials();
  }
})();

