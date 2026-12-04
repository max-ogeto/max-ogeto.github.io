// ============================================================
// Inquiry Triage Engine — client-side demo
// Flow: parse -> match -> route -> reply
// ============================================================

const state = { inventory: [] };

// ---------- boot ----------
async function init() {
  const [inv, presets] = await Promise.all([
    fetch('data/inventory.json').then(r => r.json()),
    fetch('data/sample_messages.json').then(r => r.json()),
  ]);
  state.inventory = inv;
  renderPresets(presets);

  document.getElementById('runBtn').addEventListener('click', () => {
    const msg = document.getElementById('messageInput').value.trim();
    if (!msg) return;
    runTriage(msg);
  });
}

function renderPresets(presets) {
  const wrap = document.getElementById('presets');
  presets.forEach(p => {
    const btn = document.createElement('button');
    btn.textContent = p.label;
    btn.addEventListener('click', () => {
      document.getElementById('messageInput').value = p.message;
      runTriage(p.message);
    });
    wrap.appendChild(btn);
  });
}

// ---------- step 1: extract ----------
const LOCATIONS = ['kilimani', 'westlands', 'lavington', 'karen', 'kileleshwa', 'ruaka'];

function parseMessage(raw) {
  const text = raw.toLowerCase();

  // property type
  let property_type = null;
  const brMatch = text.match(/(\d)\s*(?:br|bedroom|bed)/);
  if (brMatch) property_type = `${brMatch[1]}BR`;
  else if (/\bstudio\b/.test(text)) property_type = 'Studio';

  // location
  const location = LOCATIONS.find(loc => text.includes(loc)) || null;

  // budget: catches "45k", "45,000", "45000", "30 k"
  let budget = null;
  const kMatch = text.match(/(\d{1,3}(?:[,\s]?\d{3})?)\s*k\b/);
  if (kMatch) budget = parseInt(kMatch[1].replace(/[,\s]/g, ''), 10) * 1000;
  else {
    const fullMatch = text.match(/(\d{2,3}(?:[,\s]\d{3})+)/);
    if (fullMatch) budget = parseInt(fullMatch[1].replace(/[,\s]/g, ''), 10);
  }

  // move-in date — look for month names
  const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  let move_in = null;
  for (const m of months) {
    if (text.includes(m)) { move_in = m.charAt(0).toUpperCase() + m.slice(1); break; }
  }
  if (!move_in && /\b(asap|immediately|this weekend)\b/.test(text)) move_in = 'ASAP';

  // intent: how strong is the signal?
  let intent_level = 'low';
  if (/\b(view|viewing|visit|see it|tour)\b/.test(text)) intent_level = 'high';
  else if (/\b(available|still there|interested|moving|move in)\b/.test(text)) intent_level = 'medium';

  // missing info flags
  const missing = [];
  if (!property_type) missing.push('property_type');
  if (!location) missing.push('location');
  if (!budget) missing.push('budget');
  if (!move_in) missing.push('move_in_date');

  return { property_type, location, budget, move_in, intent_level, missing };
}

// ---------- step 2: match ----------
function matchInventory(parsed) {
  // only match if we have enough signal
  if (!parsed.property_type && !parsed.location) return { unit: null, reason: 'insufficient_signal' };

  const candidates = state.inventory.filter(u => u.status === 'available');
  const filtered = candidates.filter(u => {
    if (parsed.property_type && u.property_type !== parsed.property_type) return false;
    if (parsed.location && u.location.toLowerCase() !== parsed.location) return false;
    return true;
  });

  if (!filtered.length) return { unit: null, reason: 'no_match' };

  // if we have a budget, prefer units within budget
  if (parsed.budget) {
    const inBudget = filtered.filter(u => u.rent_kes <= parsed.budget);
    if (inBudget.length) {
      // pick the one closest to budget (best value)
      inBudget.sort((a, b) => b.rent_kes - a.rent_kes);
      return { unit: inBudget[0], reason: 'match_in_budget' };
    }
    // no in-budget match, return cheapest alternative
    filtered.sort((a, b) => a.rent_kes - b.rent_kes);
    return { unit: filtered[0], reason: 'over_budget_alternative' };
  }

  return { unit: filtered[0], reason: 'match_no_budget_signal' };
}

// ---------- step 3: route ----------
function assignStatus(parsed, matchResult) {
  // out of budget
  if (parsed.budget && matchResult.unit && matchResult.unit.rent_kes > parsed.budget) {
    return 'out';
  }
  // missing key fields -> nurture
  if (parsed.missing.length > 0 && parsed.missing.includes('budget')) {
    return 'nurture';
  }
  if (!matchResult.unit) {
    return 'nurture';
  }
  // qualified
  return 'priority';
}

// ---------- step 4: reply ----------
function draftReply(parsed, matchResult, status) {
  const unit = matchResult.unit;
  const slots = unit && unit.viewing_slots.length
    ? unit.viewing_slots.slice(0, 2).join(' or ')
    : null;

  if (status === 'priority' && unit) {
    return `Hi, thanks for reaching out.

Yes — ${unit.id} (${unit.property_type} in ${unit.location}) is still available at KES ${unit.rent_kes.toLocaleString()}/month. ${unit.notes}.

I can hold a viewing for you: ${slots}. Which works better?

Looking forward to meeting you.`;
  }

  if (status === 'out' && unit) {
    return `Hi, thanks for getting in touch.

The ${parsed.property_type || 'unit'} in ${parsed.location || 'that area'} currently starts at KES ${unit.rent_kes.toLocaleString()}/month, which is above the ${parsed.budget.toLocaleString()} budget you mentioned. I'd hate for you to waste a trip.

I do have alternatives slightly above your range if you'd like to see them — or I can keep you on file for units that come up within budget. Which works?`;
  }

  // nurture — missing info
  const ask = [];
  if (parsed.missing.includes('budget')) ask.push('your budget range');
  if (parsed.missing.includes('location')) ask.push('your preferred location');
  if (parsed.missing.includes('property_type')) ask.push('how many bedrooms you need');
  if (parsed.missing.includes('move_in_date')) ask.push('your ideal move-in date');

  return `Hi, thanks for reaching out!

To point you to the right units, could you share ${ask.join(', ')}?

Once I have those, I'll send a shortlist with viewing times. Talk soon.`;
}

// ---------- orchestrator ----------
function runTriage(rawMessage) {
  const parsed = parseMessage(rawMessage);
  const matchResult = matchInventory(parsed);
  const status = assignStatus(parsed, matchResult);
  const reply = draftReply(parsed, matchResult, status);

  const crmRow = {
    timestamp: new Date().toISOString(),
    raw_message: rawMessage,
    ...parsed,
    matched_unit: matchResult.unit ? matchResult.unit.id : null,
    status,
  };

  render({ parsed, matchResult, status, reply, crmRow });
}

// ---------- render ----------
function render({ parsed, matchResult, status, reply, crmRow }) {
  document.getElementById('outputPanel').hidden = false;

  // status badge
  const badge = document.getElementById('statusBadge');
  const map = {
    priority: ['Priority — Ready to View', 'priority'],
    nurture:  ['Nurture — Missing Info',   'nurture'],
    out:      ['Out of Budget',            'out'],
  };
  const [label, cls] = map[status] || ['Unknown', ''];
  badge.textContent = label;
  badge.className = `status-badge ${cls}`;

  // extracted json
  document.getElementById('extractedJson').textContent =
    JSON.stringify(parsed, null, 2);

  // matched unit
  const matchEl = document.getElementById('matchedUnit');
  if (matchResult.unit) {
    const u = matchResult.unit;
    matchEl.className = 'match-card';
    matchEl.innerHTML = `
      <div class="m-id">${u.id}</div>
      <div>${u.property_type} · ${u.location} · KES ${u.rent_kes.toLocaleString()}/mo</div>
      <div class="m-meta">${u.notes} · Status: ${u.status}</div>
      <div class="m-meta">Reason: ${matchResult.reason.replace(/_/g, ' ')}</div>
    `;
  } else {
    matchEl.className = 'match-card empty';
    matchEl.textContent = `No match — ${matchResult.reason.replace(/_/g, ' ')}`;
  }

  // crm row
  document.getElementById('crmRow').textContent =
    JSON.stringify(crmRow, null, 2);

  // reply
  document.getElementById('draftReply').textContent = reply;

  // scroll into view on mobile
  document.getElementById('outputPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

init();