// public/js/secretariat.js

const tbody = document.getElementById("rows");
const msg = document.getElementById("msg");

// ---------------- AUTH GUARD (handles BFCache/back button) ----------------
async function authGuard() {
  try {
    const res = await fetch("/api/me", { cache: "no-store" });
    if (res.status === 401) {
      window.location.replace("/login.html");
      return false;
    }
    return true;
  } catch (e) {
    window.location.replace("/login.html");
    return false;
  }
}

// Fires even when page is restored from BFCache (back/forward)
window.addEventListener("pageshow", async (e) => {
  const ok = await authGuard();
  if (!ok) return;

  // If restored from BFCache, reload data
  if (e.persisted) {
    loadTheses();
  }
});

// Extra safety: when tab becomes visible again
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible") {
    await authGuard();
  }
});

// ---------------- HELPERS ----------------
function setRowJsonMsg(topicId, text, ok = true) {
  const el = document.getElementById(`jsonMsg-${topicId}`);
  if (!el) return;
  el.className = ok ? "small text-success" : "small text-danger";
  el.textContent = text || "";
}

function fmtDateTime(x) {
  if (!x) return "-";
  const d = new Date(x);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleString("el-GR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function safeReadJsonOrRedirect(res) {
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) {
    // server επέστρεψε HTML (π.χ. redirect/login)
    window.location.replace("/login.html");
    return null;
  }
  return await res.json();
}

// ---------------- DATA LOADING ----------------
async function loadTheses() {
  msg.textContent = "";

  const res = await fetch("/api/secretariat/theses", { cache: "no-store" });
  if (res.status === 401) return window.location.replace("/login.html");
  if (res.status === 403) return (document.body.innerHTML = "Forbidden");

  const data = await safeReadJsonOrRedirect(res);
  if (!data) return;

  if (!data.ok) {
    msg.textContent = "Σφάλμα φόρτωσης.";
    return;
  }

  tbody.innerHTML = "";

  (data.theses || []).forEach((t) => {
    const tr = document.createElement("tr");

    const gsText =
      t.gs_approval_number && t.gs_approval_year
        ? `${t.gs_approval_number}/${t.gs_approval_year}`
        : "-";

    const activeInfo =
      t.status === "ACTIVE" || t.status === "UNDER_REVIEW"
        ? `<div class="small text-muted mt-1 lh-sm">
             <strong>ACTIVE από:</strong> ${fmtDateTime(t.active_at)}
           </div>`
        : "";

    const completeBtn =
      t.status === "ACTIVE" || t.status === "UNDER_REVIEW"
        ? `<button class="btn btn-sm btn-success completeBtn" data-id="${t.id}">Complete</button>`
        : "";

    // Modal button (description shown only in popup)
    const descBtn = `
      <button class="btn btn-sm btn-outline-secondary mt-1 descBtn"
        data-title="${encodeURIComponent(t.title || "")}"
        data-summary="${encodeURIComponent(t.summary || "")}">
        Περιγραφή
      </button>
    `;

    tr.innerHTML = `
      <td>${t.id}</td>
      <td>
        <div class="fw-semibold">${t.title || ""}</div>
        <div>${descBtn}</div>
        ${activeInfo}
      </td>

      <td style="white-space:nowrap;">${t.student || "-"}</td>
      <td style="white-space:nowrap;">${t.supervisor || "-"}</td>
      <td>${t.status}</td>
      <td>${gsText}</td>
      <td>
        <div class="d-flex flex-column gap-2">

          <div class="d-flex gap-2 flex-wrap">
            <button class="gsBtn btn btn-sm btn-outline-primary" data-id="${t.id}">
              Καταχώρηση ΑΠ ΓΣ
            </button>
            <button class="cancelBtn btn btn-sm btn-outline-danger" data-id="${t.id}">
              Ακύρωση
            </button>
            ${completeBtn}
          </div>

          <div class="border rounded p-2 bg-light">
            <div class="small fw-semibold mb-1">
              Εισαγωγή δεδομένων (JSON) για αυτή τη διπλωματική
            </div>

            <input
              class="form-control form-control-sm jsonFile"
              type="file"
              accept="application/json,.json"
              data-id="${t.id}"
            />

            <div class="d-flex align-items-center gap-2 mt-2">
              <button class="jsonUploadBtn btn btn-sm btn-secondary" data-id="${t.id}">
                Upload JSON
              </button>
              <span class="small text-muted" id="jsonMsg-${t.id}"></span>
            </div>

            <div class="small text-muted mt-1">
              (Το JSON ενημερώνει στοιχεία φοιτητή/επιβλέποντα/τριμελούς για το συγκεκριμένο θέμα)
            </div>
          </div>

        </div>
      </td>
    `;

    tbody.appendChild(tr);
  });

  // ---------------- BUTTON WIRING ----------------
  document.querySelectorAll(".gsBtn").forEach((b) => {
    b.addEventListener("click", async () => {
      const id = b.getAttribute("data-id");
      await setGsApproval(id);
    });
  });

  document.querySelectorAll(".cancelBtn").forEach((b) => {
    b.addEventListener("click", async () => {
      const id = b.getAttribute("data-id");
      await cancelThesis(id);
    });
  });

  document.querySelectorAll(".jsonUploadBtn").forEach((b) => {
    b.addEventListener("click", async () => {
      const id = b.getAttribute("data-id");
      await uploadJsonForThesis(id);
    });
  });

  document.querySelectorAll(".completeBtn").forEach((b) => {
    b.addEventListener("click", async () => {
      const id = b.getAttribute("data-id");

      const res = await fetch(`/api/topics/${id}/complete`, { method: "POST" });
      const data = await safeReadJsonOrRedirect(res);
      if (!data) return;

      if (!data.ok) {
        alert(data.message || "Error");
        return;
      }

      alert("✅ Η διπλωματική σημειώθηκε ως COMPLETED.");
      loadTheses();
    });
  });

  // Description modal
  document.querySelectorAll(".descBtn").forEach((b) => {
    b.addEventListener("click", () => {
      const title = decodeURIComponent(b.getAttribute("data-title") || "");
      const summary = decodeURIComponent(b.getAttribute("data-summary") || "");

      const titleEl = document.getElementById("descModalTopicTitle");
      const textEl = document.getElementById("descModalText");

      if (titleEl) titleEl.textContent = title || "(Χωρίς τίτλο)";
      if (textEl) textEl.textContent = summary || "—";

      const modalEl = document.getElementById("descModal");
      const modal = new bootstrap.Modal(modalEl);
      modal.show();
    });
  });
}

// ---------------- ACTIONS ----------------
async function setGsApproval(id) {
  const number = prompt("Αριθμός ΑΠ ΓΣ:");
  if (!number) return;

  const year = prompt("Έτος ΓΣ:");
  if (!year) return;

  const res = await fetch(`/api/secretariat/theses/${id}/gs-approval`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ number, year }),
  });

  const data = await safeReadJsonOrRedirect(res);
  if (!data) return;

  if (!data.ok) return alert(data.message || "Error");

  alert("✅ Καταχωρήθηκε ΑΠ ΓΣ");
  loadTheses();
}

async function cancelThesis(id) {
  const number = prompt("Αριθμός ΓΣ ακύρωσης:");
  if (!number) return;

  const year = prompt("Έτος ΓΣ ακύρωσης:");
  if (!year) return;

  const reason = prompt("Λόγος ακύρωσης (προαιρετικό):") || "";

  const res = await fetch(`/api/secretariat/theses/${id}/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ number, year, reason }),
  });

  const data = await safeReadJsonOrRedirect(res);
  if (!data) return;

  if (!data.ok) return alert(data.message || "Error");

  alert("✅ Ακυρώθηκε");
  loadTheses();
}

async function uploadJsonForThesis(topicId) {
  const fileInput = document.querySelector(`.jsonFile[data-id="${topicId}"]`);
  if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
    setRowJsonMsg(topicId, "Διάλεξε πρώτα JSON αρχείο.", false);
    return;
  }

  setRowJsonMsg(topicId, "Ανέβασμα...", true);

  const fd = new FormData();
  fd.append("json", fileInput.files[0]);

  const res = await fetch(`/api/secretariat/theses/${topicId}/import-json`, {
    method: "POST",
    body: fd,
  });

  const data = await safeReadJsonOrRedirect(res);
  if (!data) return;

  if (!data.ok) {
    setRowJsonMsg(topicId, data.message || "Upload failed", false);
    return;
  }

  setRowJsonMsg(topicId, "✅ Ανέβηκε!", true);
  fileInput.value = "";
  setTimeout(() => setRowJsonMsg(topicId, ""), 5000);
}

// ---------------- LOGOUT ----------------
document.getElementById("logoutBtn").addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  window.location.replace("/login.html");
});

// ---------------- INITIAL LOAD ----------------
(async () => {
  const ok = await authGuard();
  if (!ok) return;
  loadTheses();
})();
