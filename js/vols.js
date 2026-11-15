// =========================================================================
// TRANSPORT AÉROPORT & BILLETS D'ACTIVITÉS
// =========================================================================
const TRANSPORT_KEY = "iceland_transport_v1";
const TICKETS_KEY = "iceland_activity_tickets_v1";

const TICKET_CATS = {
  glacier:   { label: "Glacier & Grotte", emoji: "🧊", color: "#7fe3ff" },
  bains:     { label: "Bains chauds",     emoji: "♨️", color: "#5dffb0" },
  excursion: { label: "Excursion",        emoji: "🌋", color: "#ffd27a" },
  culture:   { label: "Culture & Visite", emoji: "🏛️", color: "#b79cff" },
  autre:     { label: "Réservation",      emoji: "🎟️", color: "#ff8ec7" }
};

const DEFAULT_ACTIVITY_TICKETS = [
  {
    id: "tk_grotte",
    title: "Grotte de glace Vatnajökull",
    cat: "glacier",
    date: "Samedi 30 Janvier 2027",
    time: "09h30 - 13h30",
    location: "Lagune de Jökulsárlón (Point RDV Super Jeep)",
    ref: "",
    pax: "Corentin & Amandine (2 pers.)",
    url: "",
    notes: "Arriver 15 min avant le départ. Crampons et casque fournis."
  },
  {
    id: "tk_secret_lagoon",
    title: "Secret Lagoon (Gamla Laugin)",
    cat: "bains",
    date: "Dimanche 31 Janvier 2027",
    time: "16h15 - 18h30",
    location: "Hvammsvegur, 845 Flúðir",
    ref: "",
    pax: "Corentin & Amandine (2 pers.)",
    url: "",
    notes: "Maillots de bain + serviettes dans le sac à dos."
  },
  {
    id: "tk_tunnel",
    title: "Tunnel de lave Raufarhólshellir",
    cat: "excursion",
    date: "Mardi 26 Janvier 2027",
    time: "13h30 - 15h00",
    location: "Route 39 (Þrengslavegur), Þorlákshöfn",
    ref: "",
    pax: "Corentin & Amandine (2 pers.)",
    url: "",
    notes: "Visite guidée standard 1h. Chaussures de marche recommandées."
  }
];

function getTransport() {
  try { return JSON.parse(localStorage.getItem(TRANSPORT_KEY) || "{}"); } catch (e) { return {}; }
}

function renderTransport() {
  const t = getTransport();
  ['arrival', 'departure'].forEach(id => {
    const sel = document.getElementById(`tr-${id}-mode`);
    const inp = document.getElementById(`tr-${id}-notes`);
    if (sel) sel.value = (t[id] && t[id].mode) || '';
    if (inp) inp.value = (t[id] && t[id].notes) || '';
  });
}

async function saveTransport(id) {
  const t = getTransport();
  t[id] = {
    mode: document.getElementById(`tr-${id}-mode`).value,
    notes: document.getElementById(`tr-${id}-notes`).value.trim()
  };
  localStorage.setItem(TRANSPORT_KEY, JSON.stringify(t));
  if (supabaseClient && navigator.onLine) {
    await supabaseClient.from('iceland_transport').upsert([{
      id,
      mode: t[id].mode,
      notes: t[id].notes,
      updated_at: new Date().toISOString()
    }]);
  }
}

// ---------- Gestion des billets d'activités ----------
function getTickets() {
  try {
    const raw = JSON.parse(localStorage.getItem(TICKETS_KEY));
    if (Array.isArray(raw)) return raw;
  } catch (e) {}
  return DEFAULT_ACTIVITY_TICKETS.map(x => ({ ...x }));
}

async function persistTickets(list) {
  localStorage.setItem(TICKETS_KEY, JSON.stringify(list));
  renderTickets();
  if (window.notifyLocalSync) window.notifyLocalSync('tickets');

  if (supabaseClient && navigator.onLine) {
    await supabaseClient.from('iceland_transport').upsert([{
      id: 'activity_tickets',
      mode: 'tickets_v1',
      notes: JSON.stringify(list),
      updated_at: new Date().toISOString()
    }]);
  }
}

function safeTicketUrl(raw) {
  let v = (raw || '').trim();
  if (!v) return '';
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  try {
    const u = new URL(v);
    return /^https?:$/.test(u.protocol) ? escapeHtml(u.href) : '';
  } catch (e) {
    return '';
  }
}

function renderTickets() {
  const container = document.getElementById("activity-tickets-container");
  if (!container) return;
  const list = getTickets();

  if (!list.length) {
    container.innerHTML = `<div class="empty-note">Aucun billet d’activité enregistré. Clique sur <strong>« Ajouter un billet »</strong> pour conserver tes réservations.</div>`;
    return;
  }

  container.innerHTML = list.map((tk) => {
    const cat = TICKET_CATS[tk.cat] || TICKET_CATS.autre;
    const href = safeTicketUrl(tk.url);
    return `
      <article class="pass pass-activity" style="--dc:${cat.color}">
        <div class="pass-main">
          <div class="pass-top">
            <span class="pass-air">${cat.emoji} ${escapeHtml(cat.label)}${tk.ref ? ` • #${escapeHtml(tk.ref)}` : ''}</span>
            <span class="pass-date">${escapeHtml(tk.date || 'Date à préciser')}</span>
          </div>
          <h4 class="act-title">${escapeHtml(tk.title)}</h4>
          <div class="act-meta">
            ${tk.time ? `<span>⏰ ${escapeHtml(tk.time)}</span>` : ''}
            ${tk.location ? `<span>📍 ${escapeHtml(tk.location)}</span>` : ''}
          </div>
          ${tk.notes ? `<div class="act-notes">${escapeHtml(tk.notes)}</div>` : ''}
          <div class="pass-pax" style="margin-top:10px;"><small>Participants</small><b>${escapeHtml(tk.pax || 'Corentin & Amandine')}</b></div>
        </div>
        <div class="pass-stub">
          <div class="stub-row">
            <span>Statut</span>
            <strong class="ok">${tk.ref || href ? 'Billet prêt' : 'À compléter'}</strong>
          </div>
          <div class="stub-row">
            <span>Réf. réservation</span>
            ${tk.ref
              ? `<button type="button" class="ticket-ref-btn" onclick="copyTicketRef('${escAttr(tk.ref)}')" title="Copier le numéro">${escapeHtml(tk.ref)} 📋</button>`
              : `<em>Non renseignée</em>`}
          </div>
          <div class="stub-btns">
            ${href ? `<a href="${href}" target="_blank" rel="noopener noreferrer" class="btn-aurora sm"><i data-lucide="external-link"></i> Ouvrir le billet</a>` : ''}
            <button type="button" onclick="editTicket('${escAttr(tk.id)}')" class="btn-ghost sm"><i data-lucide="edit-3"></i> Modifier</button>
            <button type="button" onclick="removeTicket('${escAttr(tk.id)}')" class="btn-quiet danger" aria-label="Supprimer ce billet"><i data-lucide="trash-2"></i></button>
          </div>
          <div class="barcode" aria-hidden="true"></div>
        </div>
      </article>
    `;
  }).join('');

  if (window.lucide) lucide.createIcons();
}

function openTicketForm(ticketToEdit = null) {
  const box = document.getElementById("ticketFormBox");
  if (!box) return;
  document.getElementById("ticketFormTitle").innerHTML = ticketToEdit
    ? `<i data-lucide="edit-3"></i> Modifier le billet`
    : `<i data-lucide="ticket"></i> Nouveau billet d’activité`;
  document.getElementById("ticketEditId").value = ticketToEdit ? ticketToEdit.id : "";
  document.getElementById("ticketTitle").value = ticketToEdit ? ticketToEdit.title : "";
  document.getElementById("ticketCat").value = ticketToEdit ? (ticketToEdit.cat || "glacier") : "glacier";
  document.getElementById("ticketDate").value = ticketToEdit ? (ticketToEdit.date || "Samedi 30 Janvier 2027") : "Samedi 30 Janvier 2027";
  document.getElementById("ticketTime").value = ticketToEdit ? (ticketToEdit.time || "") : "";
  document.getElementById("ticketLocation").value = ticketToEdit ? (ticketToEdit.location || "") : "";
  document.getElementById("ticketRef").value = ticketToEdit ? (ticketToEdit.ref || "") : "";
  document.getElementById("ticketPax").value = ticketToEdit ? (ticketToEdit.pax || "Corentin & Amandine (2 pers.)") : "Corentin & Amandine (2 pers.)";
  document.getElementById("ticketUrl").value = ticketToEdit ? (ticketToEdit.url || "") : "";
  document.getElementById("ticketNotes").value = ticketToEdit ? (ticketToEdit.notes || "") : "";

  box.classList.remove("hidden");
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  if (window.lucide) lucide.createIcons();
}

function closeTicketForm() {
  document.getElementById("ticketFormBox")?.classList.add("hidden");
}

function editTicket(id) {
  const item = getTickets().find(t => t.id === id);
  if (item) openTicketForm(item);
}

async function saveTicketForm() {
  const title = document.getElementById("ticketTitle").value.trim();
  if (!title) {
    document.getElementById("ticketTitle").focus();
    return;
  }
  const editId = document.getElementById("ticketEditId").value;
  const payload = {
    id: editId || ("tk_" + Date.now().toString(36)),
    title,
    cat: document.getElementById("ticketCat").value,
    date: document.getElementById("ticketDate").value,
    time: document.getElementById("ticketTime").value.trim(),
    location: document.getElementById("ticketLocation").value.trim(),
    ref: document.getElementById("ticketRef").value.trim(),
    pax: document.getElementById("ticketPax").value.trim() || "Corentin & Amandine (2 pers.)",
    url: document.getElementById("ticketUrl").value.trim(),
    notes: document.getElementById("ticketNotes").value.trim()
  };

  const list = getTickets();
  if (editId) {
    const idx = list.findIndex(t => t.id === editId);
    if (idx >= 0) list[idx] = payload;
    else list.push(payload);
  } else {
    list.push(payload);
  }

  closeTicketForm();
  await persistTickets(list);
  if (window.showToast) window.showToast(`Billet <b>${escapeHtml(title)}</b> enregistré ✓`);
}

async function removeTicket(id) {
  const item = getTickets().find(t => t.id === id);
  if (!item || !confirm(`Supprimer le billet « ${item.title} » ?`)) return;
  const list = getTickets().filter(t => t.id !== id);
  await persistTickets(list);
}

async function resetDefaultTickets() {
  if (!confirm("Rétablir les 3 billets d'activités par défaut ?")) return;
  await persistTickets(DEFAULT_ACTIVITY_TICKETS.map(x => ({ ...x })));
}

function copyTicketRef(ref) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(ref).catch(() => {});
  }
  if (window.showToast) window.showToast(`Référence <b>${escapeHtml(ref)}</b> copiée ✓`);
}

async function syncTransport() {
  if (!supabaseClient) return;
  const { data, error } = await supabaseClient.from('iceland_transport').select('*');
  if (error || !data || !data.length) return;
  const t = {};
  data.forEach(r => {
    if (r.id === 'arrival' || r.id === 'departure') {
      t[r.id] = { mode: r.mode || '', notes: r.notes || '' };
    } else if (r.id === 'activity_tickets' && r.notes) {
      try {
        const parsed = JSON.parse(r.notes);
        if (Array.isArray(parsed) && localStorage.getItem(TICKETS_KEY) !== r.notes) {
          localStorage.setItem(TICKETS_KEY, r.notes);
          renderTickets();
        }
      } catch (e) {}
    } else if (r.id === 'budget_v2' && r.notes) {
      try {
        const parsed = JSON.parse(r.notes);
        if (Array.isArray(parsed) && typeof normalizeBudgetList === 'function') {
          const norm = JSON.stringify(normalizeBudgetList(parsed));
          if (localStorage.getItem("iceland_budget_v1") !== norm) {
            localStorage.setItem("iceland_budget_v1", norm);
            if (typeof renderBudget === 'function') renderBudget();
          }
        }
      } catch (e) {}
    }
  });
  localStorage.setItem(TRANSPORT_KEY, JSON.stringify(t));
  renderTransport();
}

renderTransport();
renderTickets();
