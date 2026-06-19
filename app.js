// -------------------------------------------------------------
// NEEL SCORING - APPLICATION STATE & ADAPTIVE SCORING LOGIC
// -------------------------------------------------------------

// 1. DATA STATE MODEL
let tournaments = [];

// Active App State
let currentTournamentId = null;
let currentTab = "overview";
let notificationsList = {};
let activeSort = { column: "pts", direction: "desc" };

// Wizard Config State
let wizardCurrentStep = 1;
const availableEmojis = ["🏏", "🏆", "🛡️", "⚡", "🔥", "👑", "🚀", "💻", "📈", "⚙️", "📣", "⭐", "🐉", "🐯", "🦁", "🦖", "🦅", "⚔️", "🏹", "🐈", "🐕"];

// Live Scorer State Engine
let liveScorerState = {
  matchId: null,
  battingTeam: "",
  bowlingTeam: "",
  innings: 1, // 1 or 2
  score: 0,
  wickets: 0,
  balls: 0,
  target: null,
  maxOvers: 20,
  maxWickets: 10,
  batsman1: { name: "", runs: 0, balls: 0 },
  batsman2: { name: "", runs: 0, balls: 0 },
  bowler: { name: "", runs: 0, wickets: 0, ballsBowled: 0 },
  ballByBall: [],
  history: []
};

// Dynamic Player Statistics aggregation

// 2. INITIALIZATION
window.addEventListener("DOMContentLoaded", () => {
  initApp();
});

// Storage & Sharing Utilities
function loadTournamentsFromStorage() {
  const stored = localStorage.getItem("neel_scoring_tournaments");
  if (stored) {
    try {
      tournaments = JSON.parse(stored);
    } catch (e) {
      console.error("Failed to parse stored tournaments", e);
      tournaments = [];
    }
  } else {
    tournaments = [];
  }
}

function saveTournamentsToStorage() {
  localStorage.setItem("neel_scoring_tournaments", JSON.stringify(tournaments));
  saveAppState();
}

function saveAppState() {
  localStorage.setItem("neel_scoring_active_tournament_id", currentTournamentId || "");
  localStorage.setItem("neel_scoring_active_tab", currentTab || "overview");
  localStorage.setItem("neel_scoring_live_state", JSON.stringify(liveScorerState));
}

function loadAppState() {
  currentTournamentId = localStorage.getItem("neel_scoring_active_tournament_id") || null;
  currentTab = localStorage.getItem("neel_scoring_active_tab") || "overview";
  const storedLive = localStorage.getItem("neel_scoring_live_state");
  if (storedLive) {
    try {
      liveScorerState = JSON.parse(storedLive);
    } catch (e) {
      console.error("Failed to parse stored live scorer state", e);
    }
  }
}

function encodeTournament(tourney) {
  const json = JSON.stringify(tourney);
  return btoa(encodeURIComponent(json).replace(/%([0-9A-F]{2})/g, function(match, p1) {
    return String.fromCharCode(parseInt(p1, 16));
  }));
}

function decodeTournament(base64Str) {
  const cleanBase64 = base64Str.replace(/ /g, "+");
  const json = decodeURIComponent(Array.prototype.map.call(atob(cleanBase64), function(c) {
    return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
  }).join(''));
  return JSON.parse(json);
}

function initApp() {
  loadTournamentsFromStorage();
  loadAppState();
  setupEventListeners();
  initWizard();
  loadLiveMatchStateFromSeed();

  const urlParams = new URLSearchParams(window.location.search);
  const shareData = urlParams.get("share");
  const cloudId = urlParams.get("id"); // Get npoint bin ID

  if (cloudId) {
    // Show loading state in dashboard
    const dashboard = document.getElementById("tournaments-list-grid");
    if (dashboard) {
      dashboard.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; padding: 4rem 2rem;" class="card">
          <div class="spinner" style="display:inline-block; width:40px; height:40px; border:4px solid var(--primary-color); border-radius:50%; border-top-color:transparent; animation:spin 1s infinite linear;"></div>
          <h3 style="margin-top: 1rem; font-size: 1.5rem;">Loading Shared Tournament...</h3>
          <p style="margin-top: 0.5rem; color: var(--text-muted);">Fetching details from the cloud datastore.</p>
        </div>
      `;
    }

    fetch(`https://api.npoint.io/${cloudId}`)
      .then(response => {
        if (!response.ok) {
          throw new Error("Failed to fetch from cloud");
        }
        return response.json();
      })
      .then(sharedTourney => {
        if (sharedTourney && sharedTourney.id) {
          const idx = tournaments.findIndex(t => t.id === sharedTourney.id);
          if (idx !== -1) {
            tournaments[idx] = sharedTourney;
          } else {
            tournaments.push(sharedTourney);
          }
          saveTournamentsToStorage();

          // Clean parameters
          window.history.replaceState({}, document.title, window.location.pathname);

          renderDashboard();
          openTournamentHub(sharedTourney.id);
        } else {
          throw new Error("Invalid tournament data");
        }
      })
      .catch(err => {
        console.error("Cloud load error:", err);
        alert("Failed to load shared tournament from the cloud. Reverting to dashboard.");
        window.history.replaceState({}, document.title, window.location.pathname);
        renderDashboard();
      });
    return;
  }

  if (shareData) {
    try {
      const sharedTourney = decodeTournament(shareData);
      const idx = tournaments.findIndex(t => t.id === sharedTourney.id);
      if (idx !== -1) {
        tournaments[idx] = sharedTourney;
      } else {
        tournaments.push(sharedTourney);
      }
      saveTournamentsToStorage();
      
      // Clean query parameters from URL
      window.history.replaceState({}, document.title, window.location.pathname);
      
      renderDashboard();
      openTournamentHub(sharedTourney.id);
      return;
    } catch (e) {
      console.error("Failed to decode shared tournament", e);
      alert("Invalid or corrupted share link.");
    }
  }

  // Restore active tournament hub state if saved
  if (currentTournamentId && tournaments.some(t => t.id === currentTournamentId)) {
    renderDashboard();
    openTournamentHub(currentTournamentId);
    switchTab(currentTab);
  } else {
    renderDashboard();
  }
}

function setupEventListeners() {
  // Navigation
  document.getElementById("btn-back-to-dashboard").addEventListener("click", () => {
    switchScreen("screen-dashboard");
  });

  // Start wizard on header click
  document.getElementById("btn-create-tournament-header").addEventListener("click", () => {
    startTournamentWizard();
  });

  // Hub tabs links
  const tabLinks = document.querySelectorAll(".tab-link");
  tabLinks.forEach(link => {
    link.addEventListener("click", (e) => {
      tabLinks.forEach(l => l.classList.remove("active"));
      e.target.classList.add("active");
      switchTab(e.target.getAttribute("data-tab"));
    });
  });

  // FAB scheduling trigger
  document.getElementById("fab-add-match").addEventListener("click", () => {
    openAddMatchModal();
  });

  // Close triggers
  document.getElementById("btn-close-add-match").addEventListener("click", () => closeModal("modal-add-match"));
  document.getElementById("btn-cancel-add-match").addEventListener("click", () => closeModal("modal-add-match"));

  document.getElementById("btn-close-wicket").addEventListener("click", () => closeModal("modal-wicket"));
  document.getElementById("btn-cancel-wicket").addEventListener("click", () => closeModal("modal-wicket"));

  document.getElementById("btn-close-summary").addEventListener("click", () => closeModal("modal-match-summary"));
  document.getElementById("btn-close-summary-footer").addEventListener("click", () => closeModal("modal-match-summary"));

  // Forms Submits
  document.getElementById("form-add-match").addEventListener("submit", handleAddMatch);
  document.getElementById("form-wicket-outcome").addEventListener("submit", handleWicketDismissal);

  // Scorer Controls Setup
  const runsButtons = document.querySelectorAll(".btn-score-runs");
  runsButtons.forEach(btn => {
    btn.addEventListener("click", (e) => {
      runsButtons.forEach(b => b.classList.remove("active"));
      e.target.classList.add("active");
    });
  });

  document.getElementById("btn-submit-ball").addEventListener("click", handleBallSubmit);
  document.getElementById("btn-wicket-trigger").addEventListener("click", () => {
    // block trigger if innings limits reached
    if (isInningsLimitsReached()) {
      alert("Innings is already complete! Finish Innings or End Match.");
      return;
    }
    const select = document.getElementById("wicket-batsman");
    select.innerHTML = `
      <option value="1">${liveScorerState.batsman1.name}</option>
      <option value="2">${liveScorerState.batsman2.name}</option>
    `;
    openModal("modal-wicket");
  });

  document.getElementById("btn-undo-ball").addEventListener("click", handleUndoBall);
  document.getElementById("btn-finish-innings").addEventListener("click", handleFinishInnings);
  document.getElementById("btn-end-match").addEventListener("click", handleEndMatch);

  // Standings headers click
  const tableHeaders = document.querySelectorAll("#points-table-element th.sortable");
  tableHeaders.forEach(th => {
    th.addEventListener("click", () => {
      const column = th.getAttribute("data-sort");
      const currentDir = activeSort.column === column ? activeSort.direction : "desc";
      const newDir = currentDir === "desc" ? "asc" : "desc";
      activeSort = { column, direction: newDir };
      renderPointsTable();
    });
  });

  // Timeline Filter events
  const filterBtns = document.querySelectorAll(".btn-filter");
  filterBtns.forEach(btn => {
    btn.addEventListener("click", (e) => {
      filterBtns.forEach(b => b.classList.remove("active"));
      e.target.classList.add("active");
      renderFixtures(e.target.getAttribute("data-filter"));
    });
  });

  // Wizard Setup Controls
  document.getElementById("btn-wiz-next").addEventListener("click", nextWizardStep);
  document.getElementById("btn-wiz-prev").addEventListener("click", prevWizardStep);
  document.getElementById("btn-wiz-cancel").addEventListener("click", cancelWizard);
  document.getElementById("btn-wiz-finish").addEventListener("click", handleWizFinish);
  document.getElementById("btn-wiz-add-team").addEventListener("click", () => addTeamInputRow());
  
  // Slider update label
  const slider = document.getElementById("wiz-overs-slider");
  slider.addEventListener("input", (e) => {
    document.getElementById("wiz-overs-val").innerText = e.target.value;
  });

  // Dynamic input listeners for editable players in scorer
  document.getElementById("scorer-batsman-1-name").addEventListener("input", (e) => {
    liveScorerState.batsman1.name = e.target.value;
  });
  document.getElementById("scorer-batsman-2-name").addEventListener("input", (e) => {
    liveScorerState.batsman2.name = e.target.value;
  });
  document.getElementById("scorer-bowler-name").addEventListener("input", (e) => {
    liveScorerState.bowler.name = e.target.value;
  });

  // Direct Match Result Entry Modal events
  document.getElementById("btn-close-direct-result").addEventListener("click", () => closeModal("modal-direct-result"));
  document.getElementById("btn-cancel-direct-result").addEventListener("click", () => closeModal("modal-direct-result"));
  document.getElementById("form-direct-result").addEventListener("submit", handleDirectResultSubmit);

  // Toss Setup Modal events
  document.getElementById("btn-close-toss-setup").addEventListener("click", () => closeModal("modal-toss-setup"));
  document.getElementById("btn-cancel-toss-setup").addEventListener("click", () => closeModal("modal-toss-setup"));
  document.getElementById("form-toss-setup").addEventListener("submit", handleTossConfirm);

  // Share Tournament Event
  document.getElementById("btn-share-tournament").addEventListener("click", handleShareTournament);
}

// 3. WIZARD CONFIGURATION PANEL ENGINE
function initWizard() {
  wizardCurrentStep = 1;
  document.getElementById("wiz-teams-list").innerHTML = "";
  // Seed with 2 default team rows
  addTeamInputRow("Street Strikers", "⚡");
  addTeamInputRow("Backyard Boys", "🐯");
}

function startTournamentWizard() {
  initWizard();
  switchScreen("screen-tournament-wizard");
  goToWizardStep(1);
}

function goToWizardStep(step) {
  wizardCurrentStep = step;
  
  // panels hide/show
  document.querySelectorAll(".wizard-step-panel").forEach(p => p.classList.remove("active"));
  document.getElementById(`wizard-step-${step}`).classList.add("active");

  // indicators updates
  document.querySelectorAll(".step-indicator").forEach((ind, idx) => {
    const sNum = idx + 1;
    ind.classList.remove("active", "completed");
    
    if (sNum === step) {
      ind.classList.add("active");
    } else if (sNum < step) {
      ind.classList.add("completed");
    }
  });

  // buttons toggles
  const btnPrev = document.getElementById("btn-wiz-prev");
  const btnNext = document.getElementById("btn-wiz-next");
  const btnFinish = document.getElementById("btn-wiz-finish");

  if (step === 1) {
    btnPrev.style.display = "none";
    btnNext.style.display = "inline-flex";
    btnFinish.style.display = "none";
  } else if (step === 2) {
    btnPrev.style.display = "inline-flex";
    btnNext.style.display = "inline-flex";
    btnFinish.style.display = "none";
  } else if (step === 3) {
    btnPrev.style.display = "inline-flex";
    btnNext.style.display = "none";
    btnFinish.style.display = "inline-flex";
    compileWizardReviewSummary();
  }
}

function nextWizardStep() {
  if (wizardCurrentStep === 1) {
    const name = document.getElementById("wiz-tourney-name").value.trim();
    if (!name) {
      alert("Please enter a tournament name.");
      return;
    }
    goToWizardStep(2);
  } else if (wizardCurrentStep === 2) {
    // Validate teams
    const rows = document.querySelectorAll(".wiz-team-row");
    let valid = true;
    let teamNames = [];

    rows.forEach(row => {
      const input = row.querySelector(".wiz-team-name-input");
      const teamName = input.value.trim();
      if (!teamName) {
        valid = false;
      }
      teamNames.push(teamName);
    });

    if (!valid) {
      alert("Please ensure all custom team names are filled in.");
      return;
    }

    if (rows.length < 2) {
      alert("A tournament requires at least 2 teams to schedule matches.");
      return;
    }

    // check duplicates
    const unique = new Set(teamNames);
    if (unique.size !== teamNames.length) {
      alert("Team names must be unique.");
      return;
    }

    goToWizardStep(3);
  }
}

function prevWizardStep() {
  if (wizardCurrentStep > 1) {
    goToWizardStep(wizardCurrentStep - 1);
  }
}

function cancelWizard() {
  switchScreen("screen-dashboard");
}

function addTeamInputRow(name = "", emoji = "🏏") {
  const container = document.getElementById("wiz-teams-list");
  const row = document.createElement("div");
  row.className = "wiz-team-row";

  // create emoji picker select options
  let emojiOptsHtml = "";
  availableEmojis.forEach(em => {
    emojiOptsHtml += `<option value="${em}" ${em === emoji ? 'selected' : ''}>${em}</option>`;
  });

  row.innerHTML = `
    <select class="form-select wiz-emoji-select">
      ${emojiOptsHtml}
    </select>
    <input type="text" class="wiz-team-name-input" placeholder="Enter custom team name" value="${name}" required>
    <button type="button" class="btn-remove-team" title="Remove Team">&times;</button>
  `;

  // delete action
  row.querySelector(".btn-remove-team").addEventListener("click", () => {
    const rows = container.querySelectorAll(".wiz-team-row");
    if (rows.length <= 2) {
      alert("A tournament requires at least 2 teams.");
      return;
    }
    row.remove();
  });

  container.appendChild(row);
}

function compileWizardReviewSummary() {
  const name = document.getElementById("wiz-tourney-name").value.trim();
  const overs = document.getElementById("wiz-overs-slider").value;
  const wkts = document.getElementById("wiz-wickets-select").value;
  
  const teamRows = document.querySelectorAll(".wiz-team-row");

  document.getElementById("review-tourney-name").innerText = name;
  document.getElementById("review-overs").innerText = `${overs} overs per innings`;
  document.getElementById("review-wickets").innerText = `${wkts} wickets max`;
  document.getElementById("review-teams-count").innerText = `${teamRows.length} custom teams registered`;
}

function handleWizFinish() {
  const name = document.getElementById("wiz-tourney-name").value.trim();
  const overs = parseInt(document.getElementById("wiz-overs-slider").value);
  const wkts = parseInt(document.getElementById("wiz-wickets-select").value);
  const venuesInput = document.getElementById("wiz-venues").value.trim();
  const venuesList = venuesInput ? venuesInput.split(",").map(v => v.trim()) : ["Local Street Pitch"];

  // compile teams
  const teamRows = document.querySelectorAll(".wiz-team-row");
  const teamList = [];
  teamRows.forEach((row, index) => {
    const emoji = row.querySelector(".wiz-emoji-select").value;
    const teamName = row.querySelector(".wiz-team-name-input").value.trim();
    teamList.push({
      id: `tm_wiz_${Date.now()}_${index}`,
      name: teamName,
      logo: emoji
    });
  });

  const matches = [];

  const newTourney = {
    id: `t_wiz_${Date.now()}`,
    name,
    logo: "🏏",
    startDate: new Date().toISOString().split('T')[0],
    endDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    venues: venuesList,
    oversPerMatch: overs,
    maxWickets: wkts,
    teams: teamList,
    matches: matches
  };

  tournaments.push(newTourney);
  saveTournamentsToStorage();
  alert(`Tournament "${name}" successfully configured with ${overs} overs and max ${wkts} wickets!`);

  // Switch back to dashboard
  switchScreen("screen-dashboard");
}

// 4. SCREEN SWITCHERS
function switchScreen(screenId) {
  document.querySelectorAll(".app-screen").forEach(scr => scr.classList.remove("active"));
  document.getElementById(screenId).classList.add("active");
  
  if (screenId === "screen-dashboard") {
    currentTournamentId = null;
    renderDashboard();
  }
  saveAppState();
}

function switchTab(tabName) {
  currentTab = tabName;
  document.querySelectorAll(".tab-panel").forEach(panel => panel.classList.remove("active"));
  document.getElementById(`tab-${tabName}`).classList.add("active");

  const tourney = tournaments.find(t => t.id === currentTournamentId);
  saveAppState();

  switch (tabName) {
    case "overview":
      renderOverviewTab(tourney);
      break;
    case "fixtures":
      renderFixtures();
      break;
    case "points-table":
      renderPointsTable();
      break;
    case "live-match":
      renderLiveScorer();
      break;
    case "teams":
      renderTeams(tourney);
      break;
    case "statistics":
      renderStatistics();
      break;
  }
}

// Dashboard Screen
function renderDashboard() {
  const tournamentsGrid = document.getElementById("tournaments-list-grid");
  tournamentsGrid.innerHTML = "";

  if (tournaments.length === 0) {
    tournamentsGrid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 4rem 2rem;" class="card">
        <span style="font-size: 3.5rem;">🏏</span>
        <h3 style="margin-top: 1rem; font-size: 1.5rem;">No Tournaments Configured</h3>
        <p style="margin-top: 0.5rem; max-width: 400px; margin-left: auto; margin-right: auto; color: var(--text-muted);">
          Welcome to <strong>NEEL SCORING</strong>! Create your first localized cricket tournament and customize overs, wickets, and teams using the setup wizard.
        </p>
        <button class="btn btn-primary mt-6" onclick="startTournamentWizard()">
          + Setup Tournament
        </button>
      </div>
    `;
    document.getElementById("live-ribbon-wrapper").style.display = "none";
    return;
  }

  tournaments.forEach(tourney => {
    const totalMatches = tourney.matches.length;
    const completedMatches = tourney.matches.filter(m => m.status === "completed").length;
    const percentage = totalMatches > 0 ? Math.round((completedMatches / totalMatches) * 100) : 0;
    
    // check for live match
    const liveMatch = tourney.matches.find(m => m.status === "live");
    let livePreviewHtml = "";
    if (liveMatch) {
      livePreviewHtml = `
        <div class="live-preview-widget">
          <div class="preview-top-row">
            <span class="badge-live-static">LIVE NOW</span>
            <span class="preview-vs-teams">${liveMatch.teamA} vs ${liveMatch.teamB}</span>
          </div>
          <div class="preview-score-box">
            <span>${liveMatch.teamA}</span>
            <span>${liveMatch.scoreA}/${liveMatch.wicketsA} (${liveMatch.oversA} / ${tourney.oversPerMatch} ov)</span>
          </div>
          <div class="preview-score-desc">Venue: ${liveMatch.venue} | Max wickets: ${tourney.maxWickets}</div>
        </div>
      `;
    } else {
      livePreviewHtml = `
        <div class="live-preview-widget" style="border-style: solid; text-align: center; color: var(--text-muted); font-size: 0.8rem;">
          No active matches (Max Overs: ${tourney.oversPerMatch} | Max Wkts: ${tourney.maxWickets})
        </div>
      `;
    }

    const card = document.createElement("div");
    card.className = "card tourney-card";
    card.innerHTML = `
      <div class="tourney-card-header">
        <div class="tourney-badge-emblem">${tourney.logo}</div>
        <div class="tourney-title-grp">
          <h3 class="tourney-card-title">${tourney.name}</h3>
          <span class="tourney-card-dates">📅 ${formatDate(tourney.startDate)} - ${formatDate(tourney.endDate)}</span>
        </div>
      </div>
      <div class="progress-container">
        <div class="progress-bar-label">
          <span>Tournament Progress</span>
          <span>${completedMatches} / ${totalMatches} Played</span>
        </div>
        <div class="progress-bar">
          <div class="progress-bar-fill" style="width: ${percentage}%"></div>
        </div>
      </div>
      ${livePreviewHtml}
    `;

    card.addEventListener("click", () => {
      openTournamentHub(tourney.id);
    });

    tournamentsGrid.appendChild(card);
  });

  renderLiveRibbon();
}

function renderLiveRibbon() {
  const ribbonWrapper = document.getElementById("live-ribbon-wrapper");
  const matchesContent = document.getElementById("live-ribbon-matches");
  matchesContent.innerHTML = "";

  let totalLive = 0;

  tournaments.forEach(tourney => {
    tourney.matches.forEach(match => {
      if (match.status === "live") {
        totalLive++;
        const liveCard = document.createElement("div");
        liveCard.className = "card";
        liveCard.style.padding = "1rem";
        liveCard.style.borderLeft = "4px solid var(--danger-color)";
        liveCard.style.cursor = "pointer";
        
        liveCard.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 0.5rem;">
            <span style="font-size: 0.75rem; font-weight:700; color: var(--text-muted);">${tourney.name}</span>
            <span class="badge-live-pulse">LIVE</span>
          </div>
          <div style="font-weight:800; font-size: 1.1rem; display:flex; justify-content:space-between; margin-bottom: 0.25rem;">
            <span>${match.teamA}</span>
            <span>${match.scoreA}/${match.wicketsA}</span>
          </div>
          <div style="font-size:0.8rem; color:var(--text-muted); display:flex; justify-content:space-between;">
            <span>Overs: ${match.oversA} / ${tourney.oversPerMatch}</span>
            <span>${match.venue}</span>
          </div>
        `;

        liveCard.addEventListener("click", () => {
          openTournamentHub(tourney.id);
          switchTab("live-match");
        });

        matchesContent.appendChild(liveCard);
      }
    });
  });

  ribbonWrapper.style.display = totalLive > 0 ? "block" : "none";
}

// Control Hub overview
function openTournamentHub(tourneyId) {
  currentTournamentId = tourneyId;
  const tourney = tournaments.find(t => t.id === tourneyId);

  document.getElementById("hub-tournament-logo").innerText = tourney.logo;
  document.getElementById("hub-tournament-name").innerText = tourney.name;
  document.getElementById("hub-tournament-dates").innerText = `📅 ${formatDate(tourney.startDate)} to ${formatDate(tourney.endDate)}`;

  const tabs = document.querySelectorAll(".tab-link");
  tabs.forEach(t => t.classList.remove("active"));
  document.querySelector('.tab-link[data-tab="overview"]').classList.add("active");

  switchScreen("screen-tournament-hub");
  switchTab("overview");
}

function renderOverviewTab(tourney) {
  const total = tourney.matches.length;
  const completed = tourney.matches.filter(m => m.status === "completed").length;
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

  document.getElementById("overview-progress-fill").style.width = `${percentage}%`;
  document.getElementById("overview-progress-text").innerText = `${completed} of ${total} matches played`;
  document.getElementById("overview-progress-percentage").innerText = `${percentage}%`;

  document.getElementById("overview-stat-teams").innerText = tourney.teams.length;
  document.getElementById("overview-stat-matches").innerText = total;
  document.getElementById("overview-stat-venue").innerText = tourney.venues.length;

  const highlightCard = document.getElementById("overview-active-match-card");
  const liveMatch = tourney.matches.find(m => m.status === "live");
  
  if (liveMatch) {
    highlightCard.innerHTML = `
      <div class="highlight-label">
        <span class="badge-live-pulse">LIVE NOW</span>
        <span class="text-muted" style="font-size:0.8rem; font-weight:700;">Adaptive Engine Active</span>
      </div>
      <h2 class="highlight-title">${liveMatch.teamA} vs ${liveMatch.teamB}</h2>
      <p class="text-muted">Venue: ${liveMatch.venue} | Max Overs: ${tourney.oversPerMatch} | Max Wkts: ${tourney.maxWickets}</p>
      
      <div class="highlight-score-details">
        <span class="team-name-lbl">${liveMatch.teamA}</span>
        <span>${liveMatch.scoreA}/${liveMatch.wicketsA} (${liveMatch.oversA} ov)</span>
      </div>
      
      <div class="highlight-footer-btn">
        <button id="btn-quick-scorer" class="btn btn-primary btn-full">
          Open Scoring Desk
        </button>
      </div>
    `;

    document.getElementById("btn-quick-scorer").addEventListener("click", () => {
      const tabLinks = document.querySelectorAll(".tab-link");
      tabLinks.forEach(l => l.classList.remove("active"));
      document.querySelector('.tab-link[data-tab="live-match"]').classList.add("active");
      switchTab("live-match");
    });
  } else {
    const lastCompleted = [...tourney.matches].reverse().find(m => m.status === "completed");
    if (lastCompleted) {
      highlightCard.innerHTML = `
        <div class="highlight-label">
          <span class="badge-live-static" style="background-color: var(--primary-color);">LATEST RESULT</span>
        </div>
        <h2 class="highlight-title">${lastCompleted.teamA} vs ${lastCompleted.teamB}</h2>
        <p class="text-muted">Completed at ${lastCompleted.venue}</p>
        
        <div class="highlight-score-details">
          <div style="display:flex; flex-direction:column; gap:0.25rem;">
            <span class="team-name-lbl" style="font-size: 0.9rem;">${lastCompleted.teamA}: ${lastCompleted.scoreA}/${lastCompleted.wicketsA} (${lastCompleted.oversA} ov)</span>
            <span class="team-name-lbl" style="font-size: 0.9rem;">${lastCompleted.teamB}: ${lastCompleted.scoreB}/${lastCompleted.wicketsB} (${lastCompleted.oversB} ov)</span>
          </div>
        </div>
        <div class="summary-verdict-box" style="margin-bottom:0;">
          ${lastCompleted.result}
        </div>
      `;
    } else {
      highlightCard.innerHTML = `
        <h3 style="margin-bottom: 0.5rem;">No Matches Logged</h3>
        <p>Schedule matches inside the Fixtures tab to begin scoring.</p>
      `;
    }
  }

  // updates
  const updatesWrapper = document.getElementById("overview-recent-updates");
  updatesWrapper.innerHTML = "";
  
  const completedList = tourney.matches.filter(m => m.status === "completed").slice(-2);
  const liveList = tourney.matches.filter(m => m.status === "live");

  if (liveList.length === 0 && completedList.length === 0) {
    updatesWrapper.innerHTML = "<p class='text-muted' style='font-size:0.9rem;'>No recent matches recorded.</p>";
    return;
  }

  liveList.forEach(m => {
    const item = document.createElement("div");
    item.className = "update-item";
    item.innerHTML = `
      <span class="update-badge match-live">Live</span>
      <span class="update-msg">${m.teamA} batting at ${m.scoreA}/${m.wicketsA} against ${m.teamB}</span>
      <span class="update-time">Just Now</span>
    `;
    updatesWrapper.appendChild(item);
  });

  completedList.reverse().forEach(m => {
    const item = document.createElement("div");
    item.className = "update-item";
    item.innerHTML = `
      <span class="update-badge match-over">Completed</span>
      <span class="update-msg">${m.result} (${m.teamA} vs ${m.teamB})</span>
      <span class="update-time">Recent</span>
    `;
    updatesWrapper.appendChild(item);
  });
}

// Fixtures tab
function renderFixtures(filter = "all") {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const timeline = document.getElementById("fixtures-timeline");
  timeline.innerHTML = "";

  let filteredMatches = tourney.matches;
  if (filter === "upcoming") {
    filteredMatches = tourney.matches.filter(m => m.status === "upcoming" || m.status === "live");
  } else if (filter === "completed") {
    filteredMatches = tourney.matches.filter(m => m.status === "completed");
  }

  if (filteredMatches.length === 0) {
    timeline.innerHTML = `<div style="text-align:center; padding: 2rem; color: var(--text-muted);">No matches configured.</div>`;
    return;
  }

  // Sort: place TBD matches at the bottom, sort others chronologically
  filteredMatches.sort((a, b) => {
    if (!a.date && !b.date) return 0;
    if (!a.date) return 1;
    if (!b.date) return -1;
    
    const timeA = a.time || "00:00";
    const timeB = b.time || "00:00";
    return new Date(`${a.date}T${timeA}`) - new Date(`${b.date}T${timeB}`);
  });

  const grouped = {};
  filteredMatches.forEach(match => {
    const key = match.date || "TBD";
    if (!grouped[key]) {
      grouped[key] = [];
    }
    grouped[key].push(match);
  });

  const sortedDates = Object.keys(grouped).sort((a, b) => {
    if (a === "TBD") return 1;
    if (b === "TBD") return -1;
    return new Date(a) - new Date(b);
  });

  sortedDates.forEach(dateKey => {
    const groupDiv = document.createElement("div");
    groupDiv.className = "timeline-group";
    const groupTitle = dateKey === "TBD" ? "Schedule To Be Decided (TBD)" : formatLongDate(dateKey);
    groupDiv.innerHTML = `<div class="timeline-date-label">${groupTitle}</div>`;

    grouped[dateKey].forEach(match => {
      const matchCard = document.createElement("div");
      matchCard.className = "match-card";

      const isLive = match.status === "live";
      const isCompleted = match.status === "completed";
      const isNotified = notificationsList[match.id] || false;

      let scoreDisplayHtml = `<span class="vs-badge">VS</span>`;
      let metaBarHtml = "";

      if (isLive) {
        scoreDisplayHtml = `
          <span class="badge-live-tag">LIVE</span>
          <span style="font-family:var(--font-family-data); font-size:1.1rem; font-weight:800; color:var(--primary-color); margin-top:0.3rem;">
            ${match.scoreA}/${match.wicketsA} (${match.oversA} / ${tourney.oversPerMatch})
          </span>
        `;
        metaBarHtml = `
          <div class="match-card-meta-bar">
            <span class="match-result-verdict" style="color: var(--danger-color); font-weight:700;">Live scoring active</span>
            <button class="btn btn-secondary btn-icon" onclick="startScoringMatch('${match.id}')">
              Scoring Desk
            </button>
          </div>
        `;
      } else if (isCompleted) {
        scoreDisplayHtml = `
          <div style="font-family:var(--font-family-data); font-size:0.85rem; font-weight:800; margin: 0.2rem 0; display:flex; flex-direction:column; gap:0.1rem;">
            <span style="color:var(--text-muted);">${match.scoreA}/${match.wicketsA}</span>
            <span style="color:var(--primary-color);">${match.scoreB}/${match.wicketsB}</span>
          </div>
        `;
        metaBarHtml = `
          <div class="match-card-meta-bar">
            <span class="match-result-verdict">${match.result}</span>
            <button class="btn btn-secondary" onclick="viewMatchSummary('${match.id}')">
              Summary
            </button>
          </div>
        `;
      } else {
        metaBarHtml = `
          <div class="match-card-meta-bar">
            <span class="match-result-verdict" style="color:var(--text-muted);">Upcoming Match</span>
            <div style="display:flex; gap:0.5rem; align-items:center;">
              <button class="btn btn-secondary btn-icon" onclick="startScoringMatch('${match.id}')" style="padding: 0.4rem 0.8rem; font-size:0.8rem;">
                Start Scoring
              </button>
              <button class="btn btn-secondary btn-icon" onclick="openDirectResultModal('${match.id}')" style="padding: 0.4rem 0.8rem; font-size:0.8rem;">
                Record Result
              </button>
              <button class="btn btn-secondary btn-icon" onclick="openEditMatchModal('${match.id}')" style="padding: 0.4rem 0.8rem; font-size:0.8rem;">
                Edit
              </button>
              <button class="btn-bell-notify ${isNotified ? 'active' : ''}" onclick="toggleNotification('${match.id}')" title="Notify Me">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="${isNotified ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                  <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                </svg>
              </button>
            </div>
          </div>
        `;
      }

      matchCard.innerHTML = `
        <div class="match-details-left">
          <div class="team-logo">${getTeamLogo(tourney, match.teamA)}</div>
          <div>
            <div class="team-name">${match.teamA}</div>
          </div>
        </div>
        <div class="match-vs-divider">
          ${scoreDisplayHtml}
          <div class="match-time-label" style="margin-top: 0.25rem;">⏰ ${match.time || "TBD"}</div>
          <div class="match-venue">📍 ${match.venue}</div>
        </div>
        <div class="match-details-right">
          <div class="team-logo">${getTeamLogo(tourney, match.teamB)}</div>
          <div>
            <div class="team-name">${match.teamB}</div>
          </div>
        </div>
        ${metaBarHtml}
      `;

      groupDiv.appendChild(matchCard);
    });

    timeline.appendChild(groupDiv);
  });
}

function toggleNotification(matchId) {
  notificationsList[matchId] = !notificationsList[matchId];
  renderFixtures();
}

function openAddMatchModal() {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  
  // Set modal title
  document.getElementById("modal-add-match-title").innerText = "Add Match to Schedule";
  document.getElementById("add-match-id").value = "";

  const selectA = document.getElementById("match-team-a");
  const selectB = document.getElementById("match-team-b");
  selectA.innerHTML = "";
  selectB.innerHTML = "";

  // Enable team selects
  selectA.disabled = false;
  selectB.disabled = false;

  tourney.teams.forEach(team => {
    const opt = document.createElement("option");
    opt.value = team.name;
    opt.innerText = `${team.logo} ${team.name}`;
    selectA.appendChild(opt.cloneNode(true));
    selectB.appendChild(opt);
  });

  const selectVenue = document.getElementById("match-venue");
  selectVenue.innerHTML = "";
  tourney.venues.forEach(ven => {
    const opt = document.createElement("option");
    opt.value = ven;
    opt.innerText = ven;
    selectVenue.appendChild(opt);
  });

  // reset other inputs
  document.getElementById("match-date").value = "";
  document.getElementById("match-time").value = "";

  openModal("modal-add-match");
}

function openEditMatchModal(matchId) {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney.matches.find(m => m.id === matchId);
  if (!match) return;

  // Set modal title
  document.getElementById("modal-add-match-title").innerText = "Edit Match Details";
  document.getElementById("add-match-id").value = matchId;

  const selectA = document.getElementById("match-team-a");
  const selectB = document.getElementById("match-team-b");
  selectA.innerHTML = "";
  selectB.innerHTML = "";

  tourney.teams.forEach(team => {
    const opt = document.createElement("option");
    opt.value = team.name;
    opt.innerText = `${team.logo} ${team.name}`;
    selectA.appendChild(opt.cloneNode(true));
    selectB.appendChild(opt);
  });

  selectA.value = match.teamA;
  selectB.value = match.teamB;

  // If it's a playoff match, do not allow changing team names (they are resolved from standings/results)
  if (match.playoffStage) {
    selectA.disabled = true;
    selectB.disabled = true;
  } else {
    selectA.disabled = false;
    selectB.disabled = false;
  }

  const selectVenue = document.getElementById("match-venue");
  selectVenue.innerHTML = "";
  tourney.venues.forEach(ven => {
    const opt = document.createElement("option");
    opt.value = ven;
    opt.innerText = ven;
    selectVenue.appendChild(opt);
  });
  selectVenue.value = match.venue;

  document.getElementById("match-date").value = match.date || "";
  document.getElementById("match-time").value = match.time || "";

  openModal("modal-add-match");
}

function handleAddMatch(e) {
  e.preventDefault();
  const editMatchId = document.getElementById("add-match-id").value;
  const teamA = document.getElementById("match-team-a").value;
  const teamB = document.getElementById("match-team-b").value;
  const date = document.getElementById("match-date").value || "";
  const time = document.getElementById("match-time").value || "";
  const venue = document.getElementById("match-venue").value;

  if (teamA === teamB) {
    alert("Please select two different teams.");
    return;
  }

  const tourney = tournaments.find(t => t.id === currentTournamentId);

  if (editMatchId) {
    // EDIT MODE
    const match = tourney.matches.find(m => m.id === editMatchId);
    if (match) {
      match.teamA = teamA;
      match.teamB = teamB;
      match.date = date;
      match.time = time;
      match.venue = venue;
      alert("Match details successfully updated!");
    }
  } else {
    // ADD MODE
    const newMatch = {
      id: "m_" + Date.now(),
      date,
      time,
      teamA,
      teamB,
      venue,
      status: "upcoming",
      scoreA: 0, wicketsA: 0, oversA: 0,
      scoreB: 0, wicketsB: 0, oversB: 0,
      result: ""
    };
    tourney.matches.push(newMatch);
    alert("Match successfully scheduled!");
  }

  saveTournamentsToStorage();
  closeModal("modal-add-match");
  renderFixtures();
  renderOverviewTab(tourney);
  renderPointsTable();
}

// Points Table calculations & sorting
function renderPointsTable() {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const tbody = document.getElementById("points-table-body");
  tbody.innerHTML = "";

  let standingsMap = {};
  tourney.teams.forEach(t => {
    standingsMap[t.name] = {
      team: t.name,
      logo: t.logo,
      played: 0,
      won: 0,
      lost: 0,
      nr: 0,
      pts: 0,
      runsScored: 0,
      oversFaced: 0.0,
      runsConceded: 0,
      oversBowled: 0.0
    };
  });

  tourney.matches.forEach(match => {
    if (match.playoffStage) return; // Skip playoff matches in standings
    if (match.status === "completed") {
      const statsA = standingsMap[match.teamA];
      const statsB = standingsMap[match.teamB];
      
      if (!statsA || !statsB) return;

      statsA.played++;
      statsB.played++;

      statsA.runsScored += match.scoreA;
      statsA.oversFaced += match.oversA;
      statsA.runsConceded += match.scoreB;
      statsA.oversBowled += match.oversB;

      statsB.runsScored += match.scoreB;
      statsB.oversFaced += match.oversB;
      statsB.runsConceded += match.scoreA;
      statsB.oversBowled += match.oversA;

      if (match.result.includes(match.teamA)) {
        statsA.won++;
        statsA.pts += 2;
        statsB.lost++;
      } else if (match.result.includes(match.teamB)) {
        statsB.won++;
        statsB.pts += 2;
        statsA.lost++;
      } else {
        statsA.nr++;
        statsA.pts += 1;
        statsB.nr++;
        statsB.pts += 1;
      }
    }
  });

  let standings = Object.values(standingsMap).map(teamData => {
    let nrr = 0.00;
    if (teamData.played > 0) {
      const batRate = teamData.oversFaced > 0 ? (teamData.runsScored / teamData.oversFaced) : 0;
      const bowlRate = teamData.oversBowled > 0 ? (teamData.runsConceded / teamData.oversBowled) : 0;
      nrr = batRate - bowlRate;
    }
    return {
      ...teamData,
      nrr: parseFloat(nrr.toFixed(3))
    };
  });

  // Sort logic
  standings.sort((a, b) => {
    const col = activeSort.column;
    const dir = activeSort.direction === "asc" ? 1 : -1;

    if (col === "rank" || col === "pts") {
      if (a.pts !== b.pts) return (a.pts - b.pts) * dir;
      return (a.nrr - b.nrr) * dir;
    } else if (col === "team") {
      return a.team.localeCompare(b.team) * dir;
    } else if (col === "nrr") {
      return (a.nrr - b.nrr) * dir;
    } else {
      return (a[col] - b[col]) * dir;
    }
  });

  standings.forEach((teamData, index) => {
    const tr = document.createElement("tr");
    if (index < 3) {
      tr.className = "qualification-zone";
    }

    tr.innerHTML = `
      <td class="text-center font-bold">${index + 1}</td>
      <td class="text-left"><span style="margin-right:0.5rem; font-size:1.1rem;">${teamData.logo}</span> ${teamData.team}</td>
      <td class="text-center">${teamData.played}</td>
      <td class="text-center">${teamData.won}</td>
      <td class="text-center">${teamData.lost}</td>
      <td class="text-center">${teamData.nr}</td>
      <td class="text-center ${teamData.nrr >= 0 ? 'text-emerald-700' : 'text-rose-700'}" style="font-family: var(--font-family-data); font-weight:700;">
        ${teamData.nrr > 0 ? '+' : ''}${teamData.nrr}
      </td>
      <td class="text-center" style="font-family: var(--font-family-data); font-weight: 800; color: var(--primary-color);">${teamData.pts}</td>
    `;
    tbody.appendChild(tr);
  });

  // Render the playoffs bracket diagram
  renderPlayoffsBracket(standings);
}

// Teams tab
function renderTeams(tourney) {
  const wrapper = document.getElementById("teams-list-wrapper");
  wrapper.innerHTML = "";

  tourney.teams.forEach(team => {
    const card = document.createElement("div");
    card.className = "team-overview-card";
    card.innerHTML = `
      <div class="team-card-logo">${team.logo}</div>
      <div class="team-card-info">
        <h4>${team.name}</h4>
        <p class="text-muted">Custom Registered Club</p>
      </div>
    `;
    wrapper.appendChild(card);
  });
}

// Statistics tab
function renderStatistics() {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  if (!tourney) return;

  const runsList = document.getElementById("stats-runs-leaderboard");
  const wicketsList = document.getElementById("stats-wickets-leaderboard");

  runsList.innerHTML = "";
  wicketsList.innerHTML = "";

  const batsmenAgg = {};
  const bowlersAgg = {};

  tourney.matches.forEach(match => {
    if (match.playerStats) {
      if (match.playerStats.batsmen) {
        Object.entries(match.playerStats.batsmen).forEach(([name, stats]) => {
          const cleanName = name.trim();
          if (!cleanName) return;
          if (!batsmenAgg[cleanName]) {
            batsmenAgg[cleanName] = { runs: 0, team: stats.team || "Unknown" };
          }
          batsmenAgg[cleanName].runs += stats.runs;
        });
      }
      if (match.playerStats.bowlers) {
        Object.entries(match.playerStats.bowlers).forEach(([name, stats]) => {
          const cleanName = name.trim();
          if (!cleanName) return;
          if (!bowlersAgg[cleanName]) {
            bowlersAgg[cleanName] = { wickets: 0, team: stats.team || "Unknown" };
          }
          bowlersAgg[cleanName].wickets += stats.wickets;
        });
      }
    }
  });

  const sortedRuns = Object.entries(batsmenAgg).map(([name, data]) => ({
    name,
    runs: data.runs,
    team: data.team
  })).sort((a, b) => b.runs - a.runs);

  const sortedWickets = Object.entries(bowlersAgg).map(([name, data]) => ({
    name,
    wickets: data.wickets,
    team: data.team
  })).sort((a, b) => b.wickets - a.wickets);

  if (sortedRuns.length === 0) {
    runsList.innerHTML = `<div class="text-muted text-xs p-4 text-center">No runs recorded yet. Start live scoring matches to generate statistics.</div>`;
  } else {
    sortedRuns.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "leaderboard-item";
      row.innerHTML = `
        <div class="leaderboard-player-info">
          <span class="leaderboard-rank">#${index + 1}</span>
          <div>
            <div class="leaderboard-player-name">${item.name}</div>
            <div class="leaderboard-team-lbl">${item.team}</div>
          </div>
        </div>
        <div class="leaderboard-value">${item.runs} Runs</div>
      `;
      runsList.appendChild(row);
    });
  }

  if (sortedWickets.length === 0) {
    wicketsList.innerHTML = `<div class="text-muted text-xs p-4 text-center">No wickets recorded yet. Start live scoring matches to generate statistics.</div>`;
  } else {
    sortedWickets.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "leaderboard-item";
      row.innerHTML = `
        <div class="leaderboard-player-info">
          <span class="leaderboard-rank">#${index + 1}</span>
          <div>
            <div class="leaderboard-player-name">${item.name}</div>
            <div class="leaderboard-team-lbl">${item.team}</div>
          </div>
        </div>
        <div class="leaderboard-value">${item.wickets} Wkts</div>
      `;
      wicketsList.appendChild(row);
    });
  }
}

// 5. ADAPTIVE LIVE SCORER SUB-ENGINE
function startScoringMatch(matchId) {
  openTossModal(matchId);
}

function startScoringMatchWithToss(matchId, battingTeam, bowlingTeam, tossVerdict) {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney.matches.find(m => m.id === matchId);

  // Load custom limits from tournament wizard configs
  liveScorerState.matchId = matchId;
  liveScorerState.battingTeam = battingTeam;
  liveScorerState.bowlingTeam = bowlingTeam;
  liveScorerState.innings = 1;
  liveScorerState.score = match.scoreA || 0;
  liveScorerState.wickets = match.wicketsA || 0;
  
  liveScorerState.maxOvers = tourney.oversPerMatch || 20;
  liveScorerState.maxWickets = tourney.maxWickets || 10;
  
  // convert overs back to balls
  const oversParts = String(match.oversA || "0.0").split(".");
  const oversCount = parseInt(oversParts[0]) || 0;
  const ballsCount = parseInt(oversParts[1]) || 0;
  liveScorerState.balls = (oversCount * 6) + ballsCount;
  
  liveScorerState.target = null;
  liveScorerState.ballByBall = [];
  liveScorerState.history = [];

  // reset players names as completely empty to let users type them manually
  liveScorerState.batsman1 = { name: "Striker Batsman", runs: 0, balls: 0 };
  liveScorerState.batsman2 = { name: "", runs: 0, balls: 0 };
  liveScorerState.bowler = { name: "Active Bowler", runs: 0, wickets: 0, ballsBowled: 0 };

  // hide completes banners
  document.getElementById("scorer-innings-alert").style.display = "none";

  const tabLinks = document.querySelectorAll(".tab-link");
  tabLinks.forEach(l => l.classList.remove("active"));
  document.querySelector('.tab-link[data-tab="live-match"]').classList.add("active");
  switchTab("live-match");
}

function loadLiveMatchStateFromSeed() {
  // Tournaments start empty, no live match to load initially
}

function renderLiveScorer() {
  const state = liveScorerState;
  
  document.getElementById("scorer-batting-team").innerText = state.battingTeam;
  
  // overs display
  const oversInt = Math.floor(state.balls / 6);
  const oversRem = state.balls % 6;
  document.getElementById("scorer-overs-display").innerText = `(${oversInt}.${oversRem} / ${state.maxOvers}.0 overs)`;
  document.getElementById("scorer-score-display").innerText = `${state.score}/${state.wickets}`;

  // crr
  const crr = state.balls > 0 ? ((state.score / state.balls) * 6).toFixed(2) : "0.00";
  document.getElementById("scorer-crr-display").innerText = crr;

  const targetBox = document.getElementById("scorer-target-display");
  const rrrBox = document.getElementById("scorer-rrr-display");
  
  if (state.innings === 2 && state.target) {
    targetBox.innerText = state.target;
    const remainingBalls = (state.maxOvers * 6) - state.balls;
    if (remainingBalls > 0) {
      const runsNeeded = state.target - state.score;
      const rrr = ((runsNeeded / remainingBalls) * 6).toFixed(2);
      rrrBox.innerText = rrr >= 0 ? rrr : "0.00";
    } else {
      rrrBox.innerText = "0.00";
    }
  } else {
    targetBox.innerText = "-";
    rrrBox.innerText = "-";
  }

  // Active Batsmen / Bowler Cards inputs binding values
  document.getElementById("scorer-batsman-1-name").value = state.batsman1.name;
  document.getElementById("scorer-batsman-1-stats").innerText = `${state.batsman1.runs} (${state.batsman1.balls})`;
  
  document.getElementById("scorer-batsman-2-name").value = state.batsman2.name;
  document.getElementById("scorer-batsman-2-stats").innerText = `${state.batsman2.runs} (${state.batsman2.balls})`;

  const bowlerOvers = `${Math.floor(state.bowler.ballsBowled / 6)}.${state.bowler.ballsBowled % 6}`;
  document.getElementById("scorer-bowler-name").value = state.bowler.name;
  document.getElementById("scorer-bowler-stats").innerText = `${state.bowler.runs}/${state.bowler.wickets} (${bowlerOvers} ov)`;

  // Side statistics
  document.getElementById("scorer-max-overs-val").innerText = `${state.maxOvers} overs`;
  document.getElementById("scorer-max-wkts-val").innerText = `${state.maxWickets} wickets`;

  // Render Ball timeline
  const timelineRow = document.getElementById("scorer-ball-timeline");
  timelineRow.innerHTML = "";
  if (state.ballByBall.length === 0) {
    timelineRow.innerHTML = `<span style="font-size:0.8rem; color:var(--text-light);">Ready for ball outcomes...</span>`;
  } else {
    state.ballByBall.forEach(ball => {
      const dot = document.createElement("span");
      dot.className = "ball-dot";
      dot.innerText = ball;
      if (ball === "4") dot.classList.add("run-4");
      if (ball === "6") dot.classList.add("run-6");
      if (ball.includes("W") && !ball.includes("Wd")) dot.classList.add("wicket-dot");
      timelineRow.appendChild(dot);
    });
  }

  // Check Limits & Display Alert banner
  const alertBanner = document.getElementById("scorer-innings-alert");
  const btnSubmit = document.getElementById("btn-submit-ball");
  
  if (isInningsLimitsReached()) {
    alertBanner.style.display = "block";
    btnSubmit.classList.add("btn-secondary");
    btnSubmit.classList.remove("btn-accent");
    document.getElementById("scorer-match-state-sub").innerText = "Innings Over";
  } else {
    alertBanner.style.display = "none";
    btnSubmit.classList.remove("btn-secondary");
    btnSubmit.classList.add("btn-accent");
    document.getElementById("scorer-match-state-sub").innerText = `Innings ${state.innings} - Playing`;
  }

  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney ? tourney.matches.find(m => m.id === state.matchId) : null;
  if (match) {
    document.getElementById("scorer-active-match-title").innerText = `${match.teamA} vs ${match.teamB}`;
    document.getElementById("scorer-active-match-venue").innerText = match.venue;
    
    // Toss Verdict details
    const tossVerdictBox = document.getElementById("scorer-toss-verdict");
    if (match.tossVerdict) {
      tossVerdictBox.innerText = match.tossVerdict;
      tossVerdictBox.style.display = "block";
    } else {
      tossVerdictBox.style.display = "none";
    }
  }
}

// State limits checkers
function isInningsLimitsReached() {
  const state = liveScorerState;
  const oversLimit = state.maxOvers * 6;
  const wicketsLimit = state.maxWickets;

  if (state.wickets >= wicketsLimit) {
    return true;
  }
  if (state.balls >= oversLimit) {
    return true;
  }

  // target chase completed in innings 2
  if (state.innings === 2 && state.target && state.score >= state.target) {
    return true;
  }

  return false;
}

function saveHistory() {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney ? tourney.matches.find(m => m.id === liveScorerState.matchId) : null;
  const playerStatsSnapshot = match && match.playerStats ? JSON.parse(JSON.stringify(match.playerStats)) : null;

  const serialized = JSON.stringify({
    innings: liveScorerState.innings,
    score: liveScorerState.score,
    wickets: liveScorerState.wickets,
    balls: liveScorerState.balls,
    target: liveScorerState.target,
    batsman1: {...liveScorerState.batsman1},
    batsman2: {...liveScorerState.batsman2},
    bowler: {...liveScorerState.bowler},
    ballByBall: [...liveScorerState.ballByBall],
    playerStats: playerStatsSnapshot
  });
  liveScorerState.history.push(serialized);
}

function handleBallSubmit() {
  if (isInningsLimitsReached()) {
    alert("Innings limits reached. Please click 'Finish Innings' or 'End Match' to proceed.");
    return;
  }

  const activeRunsBtn = document.querySelector(".btn-score-runs.active");
  if (!activeRunsBtn) {
    alert("Select the runs value first.");
    return;
  }

  saveHistory();

  const runsValue = parseInt(activeRunsBtn.getAttribute("data-runs"));
  const isWide = document.getElementById("chk-wide").checked;
  const isNoBall = document.getElementById("chk-noball").checked;
  const isBye = document.getElementById("chk-bye").checked;

  let outcomeLabel = "";
  let runIncrement = runsValue;
  let ballIncrement = 1;

  if (isWide) {
    outcomeLabel = "Wd";
    runIncrement += 1;
    ballIncrement = 0;
  } else if (isNoBall) {
    outcomeLabel = "Nb";
    runIncrement += 1;
    ballIncrement = 0;
  } else if (isBye) {
    outcomeLabel = `${runsValue}B`;
    ballIncrement = 1;
  } else {
    outcomeLabel = String(runsValue);
    ballIncrement = 1;
  }

  liveScorerState.score += runIncrement;
  liveScorerState.balls += ballIncrement;
  liveScorerState.ballByBall.push(outcomeLabel);

  if (!isWide && !isBye) {
    liveScorerState.batsman1.runs += runsValue;
  }
  if (!isWide) {
    liveScorerState.batsman1.balls += ballIncrement;
  }

  liveScorerState.bowler.ballsBowled += ballIncrement;
  if (!isBye) {
    liveScorerState.bowler.runs += runIncrement;
  } else if (isNoBall) {
    liveScorerState.bowler.runs += 1;
  }

  // Strike rotate on single/triple
  if (!isWide && !isNoBall && (runsValue === 1 || runsValue === 3)) {
    rotateStrike();
  }

  // Over rotated
  if (ballIncrement === 1 && liveScorerState.balls % 6 === 0 && !isInningsLimitsReached()) {
    rotateStrike();
    liveScorerState.ballByBall = [];
    alert("Over completed! Strike rotated.");
  }

  syncScorerToMatch();

  // Update player stats in match object for leaderboards
  const strikerName = liveScorerState.batsman1.name.trim();
  const bowlerName = liveScorerState.bowler.name.trim();
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney ? tourney.matches.find(m => m.id === liveScorerState.matchId) : null;
  if (match) {
    if (!match.playerStats) {
      match.playerStats = { batsmen: {}, bowlers: {} };
    }
    
    // Update Batsman
    if (strikerName) {
      if (!match.playerStats.batsmen[strikerName]) {
        match.playerStats.batsmen[strikerName] = { runs: 0, balls: 0, team: liveScorerState.battingTeam };
      }
      if (!isWide && !isBye) {
        match.playerStats.batsmen[strikerName].runs += runsValue;
      }
      if (!isWide) {
        match.playerStats.batsmen[strikerName].balls += ballIncrement;
      }
    }
    
    // Update Bowler
    if (bowlerName) {
      if (!match.playerStats.bowlers[bowlerName]) {
        match.playerStats.bowlers[bowlerName] = { runs: 0, wickets: 0, balls: 0, team: liveScorerState.bowlingTeam };
      }
      if (!isWide && !isNoBall) {
        match.playerStats.bowlers[bowlerName].balls += ballIncrement;
      }
      if (!isBye) {
        match.playerStats.bowlers[bowlerName].runs += runIncrement;
      } else if (isNoBall) {
        match.playerStats.bowlers[bowlerName].runs += 1;
      }
    }

    saveTournamentsToStorage();
  }

  // reset inputs
  activeRunsBtn.classList.remove("active");
  document.getElementById("chk-wide").checked = false;
  document.getElementById("chk-noball").checked = false;
  document.getElementById("chk-bye").checked = false;

  renderLiveScorer();

  // Auto trigger message if just reached limits
  if (isInningsLimitsReached()) {
    alert("Notice: Innings target or limit configurations reached.");
  }
}

function rotateStrike() {
  const nonStriker = document.getElementById("scorer-batsman-2-name").value.trim();
  if (!nonStriker) {
    // Single batting mode active: strike rotation skipped
    return;
  }
  const temp = liveScorerState.batsman1;
  liveScorerState.batsman1 = liveScorerState.batsman2;
  liveScorerState.batsman2 = temp;
}

function handleUndoBall() {
  if (liveScorerState.history.length === 0) {
    alert("No history available.");
    return;
  }

  const prevState = JSON.parse(liveScorerState.history.pop());
  liveScorerState.innings = prevState.innings;
  liveScorerState.score = prevState.score;
  liveScorerState.wickets = prevState.wickets;
  liveScorerState.balls = prevState.balls;
  liveScorerState.target = prevState.target;
  liveScorerState.batsman1 = prevState.batsman1;
  liveScorerState.batsman2 = prevState.batsman2;
  liveScorerState.bowler = prevState.bowler;
  liveScorerState.ballByBall = prevState.ballByBall;

  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney ? tourney.matches.find(m => m.id === liveScorerState.matchId) : null;
  if (match && prevState.hasOwnProperty("playerStats")) {
    match.playerStats = prevState.playerStats;
  }

  syncScorerToMatch();
  saveTournamentsToStorage();
  renderLiveScorer();
}

function handleWicketDismissal(e) {
  e.preventDefault();
  
  if (isInningsLimitsReached()) {
    alert("Innings is already complete.");
    closeModal("modal-wicket");
    return;
  }

  saveHistory();

  const dismissedIndex = document.getElementById("wicket-batsman").value;
  const nextBatsmanName = document.getElementById("wicket-next-batsman").value;
  const dismissedName = dismissedIndex === "1" ? liveScorerState.batsman1.name.trim() : liveScorerState.batsman2.name.trim();

  liveScorerState.wickets += 1;
  liveScorerState.bowler.wickets += 1;
  liveScorerState.balls += 1;
  liveScorerState.bowler.ballsBowled += 1;
  liveScorerState.ballByBall.push("W");

  if (dismissedIndex === "1") {
    liveScorerState.batsman1 = { name: `${nextBatsmanName} (Striker)`, runs: 0, balls: 0 };
  } else {
    liveScorerState.batsman2 = { name: `${nextBatsmanName} (Non-striker)`, runs: 0, balls: 0 };
  }

  if (liveScorerState.balls % 6 === 0 && !isInningsLimitsReached()) {
    rotateStrike();
    liveScorerState.ballByBall = [];
    alert("Wicket fallen & Over completed! Strike rotated.");
  }

  syncScorerToMatch();

  // Update player stats in match object for leaderboards
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney ? tourney.matches.find(m => m.id === liveScorerState.matchId) : null;
  if (match) {
    if (!match.playerStats) {
      match.playerStats = { batsmen: {}, bowlers: {} };
    }

    // Dismissed batsman name
    if (dismissedName) {
      if (!match.playerStats.batsmen[dismissedName]) {
        match.playerStats.batsmen[dismissedName] = { runs: 0, balls: 0, team: liveScorerState.battingTeam };
      }
      match.playerStats.batsmen[dismissedName].balls += 1;
    }

    // Bowler
    const bowlerName = liveScorerState.bowler.name.trim();
    if (bowlerName) {
      if (!match.playerStats.bowlers[bowlerName]) {
        match.playerStats.bowlers[bowlerName] = { runs: 0, wickets: 0, balls: 0, team: liveScorerState.bowlingTeam };
      }
      match.playerStats.bowlers[bowlerName].wickets += 1;
      match.playerStats.bowlers[bowlerName].balls += 1;
    }

    saveTournamentsToStorage();
  }

  closeModal("modal-wicket");

  document.getElementById("wicket-fielder").value = "";
  document.getElementById("wicket-next-batsman").value = "";

  renderLiveScorer();

  if (isInningsLimitsReached()) {
    alert("Notice: Max Wickets configuration reached! Innings complete.");
  }
}

function handleFinishInnings() {
  if (liveScorerState.innings === 1) {
    saveHistory();
    alert(`Innings 1 Finished! ${liveScorerState.battingTeam} scored ${liveScorerState.score}/${liveScorerState.wickets}`);
    
    liveScorerState.target = liveScorerState.score + 1;
    
    // Rotate role
    const temp = liveScorerState.battingTeam;
    liveScorerState.battingTeam = liveScorerState.bowlingTeam;
    liveScorerState.bowlingTeam = temp;

    liveScorerState.score = 0;
    liveScorerState.wickets = 0;
    liveScorerState.balls = 0;
    liveScorerState.innings = 2;
    liveScorerState.ballByBall = [];

    // new bats
    liveScorerState.batsman1 = { name: "Sam (Striker)", runs: 0, balls: 0 };
    liveScorerState.batsman2 = { name: "Dev (Non-striker)", runs: 0, balls: 0 };
    liveScorerState.bowler = { name: "Rishabh (Bowler)", runs: 0, wickets: 0, ballsBowled: 0 };

    syncScorerToMatch();
    saveTournamentsToStorage();
    renderLiveScorer();
  } else {
    alert("Already in Innings 2. Click 'End Match' to save final result.");
  }
}

function handleEndMatch() {
  const state = liveScorerState;
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney.matches.find(m => m.id === state.matchId);

  let verdict = "";
  if (state.innings === 1) {
    verdict = `${state.battingTeam} won (Match finished in innings 1)`;
  } else {
    const runsA = match.scoreA;
    const runsB = state.score;

    if (runsB > runsA) {
      const wktsLeft = state.maxWickets - state.wickets;
      verdict = `${state.battingTeam} won by ${wktsLeft} wickets`;
    } else if (runsA > runsB) {
      const margin = runsA - runsB;
      verdict = `${match.teamA} won by ${margin} runs`;
    } else {
      verdict = "Match tied";
    }
  }

  match.status = "completed";
  match.scoreB = state.score;
  match.wicketsB = state.wickets;
  match.oversB = parseFloat((Math.floor(state.balls / 6) + (state.balls % 6) / 10).toFixed(1));
  match.result = verdict;

  alert(`Match Finished! Result: ${verdict}`);

  saveTournamentsToStorage();
  switchTab("overview");
  renderOverviewTab(tourney);
}

function syncScorerToMatch() {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  if (!tourney) return;
  const match = tourney.matches.find(m => m.id === liveScorerState.matchId);
  if (!match) return;

  if (liveScorerState.innings === 1) {
    match.scoreA = liveScorerState.score;
    match.wicketsA = liveScorerState.wickets;
    match.oversA = parseFloat((Math.floor(liveScorerState.balls / 6) + (liveScorerState.balls % 6) / 10).toFixed(1));
  } else {
    match.scoreB = liveScorerState.score;
    match.wicketsB = liveScorerState.wickets;
    match.oversB = parseFloat((Math.floor(liveScorerState.balls / 6) + (liveScorerState.balls % 6) / 10).toFixed(1));
  }
}

// Summary Modal
function viewMatchSummary(matchId) {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney.matches.find(m => m.id === matchId);

  const container = document.getElementById("match-summary-modal-content");
  container.innerHTML = `
    <div class="summary-vs-row">
      <div class="summary-team-card">
        <span style="font-size:2rem;">🏏</span>
        <h3 style="font-size:1.1rem;">${match.teamA}</h3>
        <span class="summary-score-lbl">${match.scoreA}/${match.wicketsA}</span>
        <span class="text-muted" style="font-size:0.8rem;">Overs: ${match.oversA} / ${tourney.oversPerMatch}</span>
      </div>
      <div class="summary-vs-middle">VS</div>
      <div class="summary-team-card">
        <span style="font-size:2rem;">🏏</span>
        <h3 style="font-size:1.1rem;">${match.teamB}</h3>
        <span class="summary-score-lbl">${match.scoreB}/${match.wicketsB}</span>
        <span class="text-muted" style="font-size:0.8rem;">Overs: ${match.oversB} / ${tourney.oversPerMatch}</span>
      </div>
    </div>
    
    <div class="summary-verdict-box">
      ${match.result}
    </div>

    <div class="summary-details-section">
      <h4>Match Parameters Summary</h4>
      <div class="summary-stat-list">
        <div class="summary-stat-row">
          <span>Date</span>
          <strong>${match.date ? formatLongDate(match.date) : "TBD"} @ ${match.time || "TBD"}</strong>
        </div>
        <div class="summary-stat-row">
          <span>Venue</span>
          <strong>${match.venue}</strong>
        </div>
        <div class="summary-stat-row">
          <span>Configuration Rules</span>
          <strong>Max Overs: ${tourney.oversPerMatch} | Max Wkts: ${tourney.maxWickets}</strong>
        </div>
      </div>
    </div>
  `;

  openModal("modal-match-summary");
}

// Helpers
function openModal(modalId) {
  document.getElementById(modalId).classList.add("active");
}

function closeModal(modalId) {
  document.getElementById(modalId).classList.remove("active");
}

function getTeamLogo(tourney, teamName) {
  const team = tourney.teams.find(t => t.name === teamName);
  return team ? team.logo : "🏏";
}

function formatDate(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d.getDate()} ${months[d.getMonth()]}`;
}

function formatLongDate(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  return d.toLocaleDateString('en-US', options);
}

// 10. PLAYOFFS BRACKET DYNAMIC GENERATOR
function renderPlayoffsBracket(standings) {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  if (!tourney) return;

  // 1. Get existing playoff matches
  const q1Match = tourney.matches.find(m => m.playoffStage === "q1");
  const q2Match = tourney.matches.find(m => m.playoffStage === "q2");
  const finalMatch = tourney.matches.find(m => m.playoffStage === "final");

  // 2. Identify top 3 standings teams
  const team1 = standings[0] ? standings[0].team : null;
  const team2 = standings[1] ? standings[1].team : null;
  const team3 = standings[2] ? standings[2].team : null;

  const team1Logo = standings[0] ? standings[0].logo : "🏏";
  const team2Logo = standings[1] ? standings[1].logo : "🏏";
  const team3Logo = standings[2] ? standings[2].logo : "🏏";

  // --- STAGE 1: Q1 ---
  let q1Team1Text = team1 ? `${team1Logo} ${team1}` : "Rank 1 Team";
  let q1Team2Text = team2 ? `${team2Logo} ${team2}` : "Rank 2 Team";
  
  if (q1Match) {
    q1Team1Text = `${getTeamLogo(tourney, q1Match.teamA)} ${q1Match.teamA}`;
    q1Team2Text = `${getTeamLogo(tourney, q1Match.teamB)} ${q1Match.teamB}`;
    if (q1Match.status === "live" || q1Match.status === "completed") {
      q1Team1Text += ` (${q1Match.scoreA}/${q1Match.wicketsA})`;
      q1Team2Text += ` (${q1Match.scoreB}/${q1Match.wicketsB})`;
    }
  }
  document.getElementById("q1-team-1").innerText = q1Team1Text;
  document.getElementById("q1-team-2").innerText = q1Team2Text;

  // Resolve Q1 Winner/Loser
  let q1Winner = "";
  let q1Loser = "";
  if (q1Match && q1Match.status === "completed") {
    if (q1Match.result.includes(q1Match.teamA)) {
      q1Winner = q1Match.teamA;
      q1Loser = q1Match.teamB;
    } else if (q1Match.result.includes(q1Match.teamB)) {
      q1Winner = q1Match.teamB;
      q1Loser = q1Match.teamA;
    } else {
      // fallback in case of ties or manual entries that don't match team name perfectly
      q1Winner = q1Match.teamA;
      q1Loser = q1Match.teamB;
    }
  }

  // --- STAGE 2: Q2 ---
  let q2Team1Text = q1Loser ? `${getTeamLogo(tourney, q1Loser)} Loser Q1 (${q1Loser})` : "Loser Q1";
  let q2Team2Text = team3 ? `${team3Logo} ${team3}` : "Rank 3 Team";

  if (q2Match) {
    q2Team1Text = `${getTeamLogo(tourney, q2Match.teamA)} ${q2Match.teamA}`;
    q2Team2Text = `${getTeamLogo(tourney, q2Match.teamB)} ${q2Match.teamB}`;
    if (q2Match.status === "live" || q2Match.status === "completed") {
      q2Team1Text += ` (${q2Match.scoreA}/${q2Match.wicketsA})`;
      q2Team2Text += ` (${q2Match.scoreB}/${q2Match.wicketsB})`;
    }
  }
  document.getElementById("q2-team-1").innerText = q2Team1Text;
  document.getElementById("q2-team-2").innerText = q2Team2Text;

  // Resolve Q2 Winner
  let q2Winner = "";
  if (q2Match && q2Match.status === "completed") {
    if (q2Match.result.includes(q2Match.teamA)) {
      q2Winner = q2Match.teamA;
    } else if (q2Match.result.includes(q2Match.teamB)) {
      q2Winner = q2Match.teamB;
    } else {
      q2Winner = q2Match.teamA;
    }
  }

  // --- STAGE 3: FINAL ---
  let finalTeam1Text = q1Winner ? `${getTeamLogo(tourney, q1Winner)} Winner Q1 (${q1Winner})` : "Winner Q1";
  let finalTeam2Text = q2Winner ? `${getTeamLogo(tourney, q2Winner)} Winner Q2 (${q2Winner})` : "Winner Q2";

  if (finalMatch) {
    finalTeam1Text = `${getTeamLogo(tourney, finalMatch.teamA)} ${finalMatch.teamA}`;
    finalTeam2Text = `${getTeamLogo(tourney, finalMatch.teamB)} ${finalMatch.teamB}`;
    if (finalMatch.status === "live" || finalMatch.status === "completed") {
      finalTeam1Text += ` (${finalMatch.scoreA}/${finalMatch.wicketsA})`;
      finalTeam2Text += ` (${finalMatch.scoreB}/${finalMatch.wicketsB})`;
    }
  }
  document.getElementById("final-team-1").innerText = finalTeam1Text;
  document.getElementById("final-team-2").innerText = finalTeam2Text;

  // Resolve Champion
  let champion = "";
  if (finalMatch && finalMatch.status === "completed") {
    if (finalMatch.result.includes(finalMatch.teamA)) {
      champion = finalMatch.teamA;
    } else if (finalMatch.result.includes(finalMatch.teamB)) {
      champion = finalMatch.teamB;
    } else {
      champion = finalMatch.teamA;
    }
  }

  // --- RENDERING ACTION BUTTONS ---
  renderStageActions("q1", q1Match, team1, team2, "#q1-actions");
  renderStageActions("q2", q2Match, q1Loser, team3, "#q2-actions", q1Match && q1Match.status === "completed");
  renderStageActions("final", finalMatch, q1Winner, q2Winner, "#final-actions", q1Match && q1Match.status === "completed" && q2Match && q2Match.status === "completed");

  // --- RENDERING CHAMPION BANNER ---
  const banner = document.getElementById("playoffs-champion-banner");
  if (champion) {
    banner.className = "playoffs-champion-banner";
    banner.innerHTML = `
      <h3>🏆 CHAMPION: ${champion} 🏆</h3>
      <p>Congratulations to the winners of the ${tourney.name}!</p>
    `;
    banner.style.display = "block";
  } else {
    banner.style.display = "none";
    banner.innerHTML = "";
  }
}

// Helper to render action buttons per stage card
function renderStageActions(stage, match, teamA, teamB, containerSelector, prerequisiteMet = true) {
  const container = document.querySelector(containerSelector);
  if (!container) return;
  container.innerHTML = "";

  if (!prerequisiteMet) {
    container.innerHTML = `<span style="font-size:0.75rem; color:var(--text-muted); font-weight:600;">Awaiting previous stage...</span>`;
    return;
  }

  const stageNames = {
    q1: "Qualifier 1",
    q2: "Qualifier 2",
    final: "Grand Final"
  };

  if (!match) {
    if (teamA && teamB) {
      const btn = document.createElement("button");
      btn.className = "btn btn-primary btn-full";
      btn.innerText = `Setup ${stageNames[stage]}`;
      btn.addEventListener("click", () => setupPlayoffMatch(stage, teamA, teamB));
      container.appendChild(btn);
    } else {
      container.innerHTML = `<span style="font-size:0.75rem; color:var(--text-muted); font-weight:600;">Standings not ready...</span>`;
    }
  } else {
    // Match exists
    if (match.status === "upcoming") {
      const btnScoring = document.createElement("button");
      btnScoring.className = "btn btn-primary btn-full";
      btnScoring.innerText = "Start Scoring";
      btnScoring.addEventListener("click", () => startScoringMatch(match.id));
      container.appendChild(btnScoring);

      const btnDirect = document.createElement("button");
      btnDirect.className = "btn btn-secondary btn-full mt-2";
      btnDirect.innerText = "Record Result";
      btnDirect.addEventListener("click", () => openDirectResultModal(match.id));
      container.appendChild(btnDirect);
    } else if (match.status === "live") {
      const badgeLive = document.createElement("div");
      badgeLive.className = "badge-live-pulse mb-2 text-center";
      badgeLive.style.width = "fit-content";
      badgeLive.style.margin = "0 auto";
      badgeLive.innerText = "LIVE";
      container.appendChild(badgeLive);

      const btnScoring = document.createElement("button");
      btnScoring.className = "btn btn-primary btn-full";
      btnScoring.innerText = "Scoring Desk";
      btnScoring.addEventListener("click", () => {
        // Go directly to live tab
        const tabLinks = document.querySelectorAll(".tab-link");
        tabLinks.forEach(l => l.classList.remove("active"));
        document.querySelector('.tab-link[data-tab="live-match"]').classList.add("active");
        switchTab("live-match");
      });
      container.appendChild(btnScoring);
    } else if (match.status === "completed") {
      const verdict = document.createElement("div");
      verdict.className = "summary-verdict-box";
      verdict.style.fontSize = "0.75rem";
      verdict.style.padding = "0.4rem";
      verdict.style.marginBottom = "0.5rem";
      verdict.innerText = match.result;
      container.appendChild(verdict);

      const btnSummary = document.createElement("button");
      btnSummary.className = "btn btn-secondary btn-full";
      btnSummary.innerText = "View Summary";
      btnSummary.addEventListener("click", () => viewMatchSummary(match.id));
      container.appendChild(btnSummary);
    }
  }
}

// Setup a playoff match object
function setupPlayoffMatch(stage, teamA, teamB) {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  if (!tourney) return;

  const existing = tourney.matches.find(m => m.playoffStage === stage);
  if (existing) return;

  const stageNames = {
    q1: "Qualifier 1",
    q2: "Qualifier 2",
    final: "Grand Final"
  };

  const newMatch = {
    id: `m_playoff_${stage}_${Date.now()}`,
    playoffStage: stage,
    date: "", 
    time: "", 
    teamA: teamA,
    teamB: teamB,
    venue: tourney.venues[0] || "Main Ground",
    status: "upcoming",
    scoreA: 0, wicketsA: 0, oversA: 0,
    scoreB: 0, wicketsB: 0, oversB: 0,
    result: ""
  };

  tourney.matches.push(newMatch);
  saveTournamentsToStorage();
  alert(`${stageNames[stage]} successfully scheduled between ${teamA} and ${teamB}!`);
  
  renderPointsTable();
  renderFixtures();
}

// 11. DIRECT MANUAL RESULT RECORDING
function openDirectResultModal(matchId) {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney.matches.find(m => m.id === matchId);

  document.getElementById("direct-match-id").value = matchId;
  document.getElementById("lbl-direct-team-a").innerText = match.teamA;
  document.getElementById("lbl-direct-team-b").innerText = match.teamB;

  // clear values
  document.getElementById("direct-score-a").value = "";
  document.getElementById("direct-wickets-a").value = "";
  document.getElementById("direct-overs-a").value = "";
  
  document.getElementById("direct-score-b").value = "";
  document.getElementById("direct-wickets-b").value = "";
  document.getElementById("direct-overs-b").value = "";
  
  document.getElementById("direct-verdict").value = "";

  // populate select options winner
  const selectWinner = document.getElementById("direct-winner");
  selectWinner.innerHTML = `
    <option value="${match.teamA}">${match.teamA} Won</option>
    <option value="${match.teamB}">${match.teamB} Won</option>
    <option value="tie">Tie / No Result</option>
  `;

  // prefill default result verdict text logic on changes
  const runAInput = document.getElementById("direct-score-a");
  const runBInput = document.getElementById("direct-score-b");
  const verdictInput = document.getElementById("direct-verdict");

  const updateVerdictText = () => {
    const rA = parseInt(runAInput.value) || 0;
    const rB = parseInt(runBInput.value) || 0;
    if (rA > rB) {
      verdictInput.value = `${match.teamA} won by ${rA - rB} runs`;
      selectWinner.value = match.teamA;
    } else if (rB > rA) {
      verdictInput.value = `${match.teamB} won`;
      selectWinner.value = match.teamB;
    } else {
      verdictInput.value = "Match tied";
      selectWinner.value = "tie";
    }
  };

  runAInput.addEventListener("input", updateVerdictText);
  runBInput.addEventListener("input", updateVerdictText);

  openModal("modal-direct-result");
}

function handleDirectResultSubmit(e) {
  e.preventDefault();
  const matchId = document.getElementById("direct-match-id").value;
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney.matches.find(m => m.id === matchId);

  const scoreA = parseInt(document.getElementById("direct-score-a").value) || 0;
  const wicketsA = parseInt(document.getElementById("direct-wickets-a").value) || 0;
  const oversA = parseFloat(document.getElementById("direct-overs-a").value) || 0.0;
  
  const scoreB = parseInt(document.getElementById("direct-score-b").value) || 0;
  const wicketsB = parseInt(document.getElementById("direct-wickets-b").value) || 0;
  const oversB = parseFloat(document.getElementById("direct-overs-b").value) || 0.0;
  
  const verdict = document.getElementById("direct-verdict").value.trim();

  // Save values
  match.status = "completed";
  match.scoreA = scoreA;
  match.wicketsA = wicketsA;
  match.oversA = oversA;
  
  match.scoreB = scoreB;
  match.wicketsB = wicketsB;
  match.oversB = oversB;
  
  match.result = verdict;

  closeModal("modal-direct-result");
  saveTournamentsToStorage();
  renderFixtures();
  renderOverviewTab(tourney);
  renderPointsTable();
}

// 12. TOSS CONFIGURATION SETUP
function openTossModal(matchId) {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney.matches.find(m => m.id === matchId);

  document.getElementById("toss-match-id").value = matchId;

  // populate toss winner selections
  const selectWinner = document.getElementById("toss-winner-select");
  selectWinner.innerHTML = `
    <option value="${match.teamA}">${match.teamA}</option>
    <option value="${match.teamB}">${match.teamB}</option>
  `;

  // reset decision
  document.getElementById("toss-decision-select").value = "bat";

  openModal("modal-toss-setup");
}

function handleTossConfirm(e) {
  e.preventDefault();
  const matchId = document.getElementById("toss-match-id").value;
  const winner = document.getElementById("toss-winner-select").value;
  const decision = document.getElementById("toss-decision-select").value;

  const tourney = tournaments.find(t => t.id === currentTournamentId);
  const match = tourney.matches.find(m => m.id === matchId);

  const loser = winner === match.teamA ? match.teamB : match.teamA;

  let battingTeam = "";
  let bowlingTeam = "";

  if (decision === "bat") {
    battingTeam = winner;
    bowlingTeam = loser;
  } else {
    battingTeam = loser;
    bowlingTeam = winner;
  }

  // Save toss verdict inside match details
  match.tossWinner = winner;
  match.tossDecision = decision;
  match.tossVerdict = `${winner} won the toss and chose to ${decision} first`;
  match.status = "live";

  closeModal("modal-toss-setup");
  saveTournamentsToStorage();
  startScoringMatchWithToss(matchId, battingTeam, bowlingTeam, match.tossVerdict);
}

// 13. SHARE TOURNAMENT TO LINK
async function handleShareTournament() {
  const tourney = tournaments.find(t => t.id === currentTournamentId);
  if (!tourney) return;

  const shareBtn = document.getElementById("btn-share-tournament");
  if (!shareBtn) return;

  const originalHtml = shareBtn.innerHTML;

  // Set button to loading state
  shareBtn.disabled = true;
  shareBtn.innerHTML = `
    <div class="spinner" style="display:inline-block; width:12px; height:12px; border:2px solid currentColor; border-radius:50%; border-top-color:transparent; animation:spin 1s infinite linear; margin-right:0.25rem; vertical-align:middle;"></div>
    Uploading...
  `;

  let shareUrl = "";
  let isFallback = false;

  try {
    const response = await fetch("https://www.npoint.io/documents", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: JSON.stringify(tourney)
      })
    });

    if (!response.ok) {
      throw new Error(`Server returned status ${response.status}`);
    }

    const data = await response.json();
    if (!data.token) {
      throw new Error("No token returned in response");
    }

    shareUrl = `${window.location.origin}${window.location.pathname}?id=${data.token}`;
  } catch (e) {
    console.error("Failed to upload tournament to cloud, using local base64 fallback:", e);
    isFallback = true;
    try {
      const encoded = encodeTournament(tourney);
      shareUrl = `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(encoded)}`;
    } catch (err) {
      console.error("Failed to generate base64 fallback share link", err);
      alert("Error generating share link.");
      shareBtn.disabled = false;
      shareBtn.innerHTML = originalHtml;
      return;
    }
  }

  // Restore button state
  shareBtn.disabled = false;
  shareBtn.innerHTML = originalHtml;

  const shareData = {
    title: `NEEL SCORING - ${tourney.name}`,
    text: `Check out the fixtures, results, standings, and statistics for the tournament "${tourney.name}" on NEEL SCORING!`,
    url: shareUrl
  };

  if (navigator.share) {
    try {
      await navigator.share(shareData);
      console.log("Successful native share");
    } catch (error) {
      if (error.name !== "AbortError") {
        console.error("Error sharing:", error);
        fallbackCopyLink(shareUrl, isFallback);
      } else {
        console.log("Share action was cancelled by the user");
      }
    }
  } else {
    fallbackCopyLink(shareUrl, isFallback);
  }
}

// Fallback Copy Link helper
function fallbackCopyLink(shareUrl, isFallback = false) {
  navigator.clipboard.writeText(shareUrl).then(() => {
    if (isFallback) {
      alert("Tournament share link (offline backup) copied to clipboard! You can send this link to others to share fixtures, brackets, results, and stats.");
    } else {
      alert("Tournament share link copied to clipboard! You can send this link to others to share fixtures, brackets, results, and stats.");
    }
  }).catch(err => {
    console.error("Failed to copy link", err);
    prompt("Copy the share link below:", shareUrl);
  });
}



