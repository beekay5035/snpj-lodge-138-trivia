(function () {
  const STORAGE_KEY = "snpj138-trivia-bench";
  const REQUEST_KEY = "snpj138-trivia-requests";
  const MINE_KEY = "snpj138-trivia-mine";
  const REQUEST_MINE_KEY = "snpj138-trivia-request-mine";
  const BOARD_KEY = "snpj138-trivia-board";
  const config = window.SNPJ_CONFIG || {};
  const shared = !!(config.supabaseUrl && config.supabaseAnonKey && window.supabase);
  const client = shared ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey) : null;

  window.SNPJStore = {
    shared: function () { return shared; },
    hostSignedIn: hostSignedIn,
    signIn: signIn,
    signOut: signOut,
    listPlayers: listPlayers,
    listRequests: listRequests,
    signup: signup,
    removePlayer: removePlayer,
    addRequest: addRequest,
    setRequestStatus: setRequestStatus,
    ownsPlayer: ownsPlayer,
    ownsRequest: ownsRequest,
    playerContact: playerContact,
    requestContact: requestContact,
    loadBoard: loadBoard,
    saveBoard: saveBoard,
    restoreExamples: restoreExamples,
    exportHostList: exportHostList,
    clearBench: clearBench
  };

  function hostSignedIn() {
    if (!shared) {
      try { return Promise.resolve(sessionStorage.getItem("snpj138-trivia-host") === "yes"); } catch (error) { return Promise.resolve(false); }
    }
    return client.auth.getSession().then(function (result) {
      const session = result.data && result.data.session;
      if (!session) return false;
      return client.from("hosts").select("user_id").eq("user_id", session.user.id).maybeSingle().then(function (row) {
        return !!(row.data && row.data.user_id);
      });
    });
  }

  function hostEmail(username) {
    const name = String(username || "").trim().toLowerCase();
    if (!name) return "";
    return name.indexOf("@") === -1 ? name + "@hosts.snpj138.local" : name;
  }

  function signIn(username, password, hostCode) {
    if (!shared) {
      if (String(hostCode || "").trim().toLowerCase() !== "strabane138") {
        return Promise.reject(new Error("That host code did not match."));
      }
      try { sessionStorage.setItem("snpj138-trivia-host", "yes"); } catch (error) {}
      return Promise.resolve(true);
    }
    return client.auth.signInWithPassword({ email: hostEmail(username), password: password }).then(function (result) {
      if (result.error) throw new Error("That username or password did not match.");
      return hostSignedIn();
    }).then(function (ok) {
      if (ok) return true;
      return client.auth.signOut().then(function () {
        throw new Error("That account is not a trivia host.");
      });
    });
  }

  function signOut() {
    if (!shared) {
      try { sessionStorage.removeItem("snpj138-trivia-host"); } catch (error) {}
      return Promise.resolve();
    }
    return client.auth.signOut();
  }

  function listPlayers() {
    if (!shared) return Promise.resolve(readSaved());
    return client.from("bench_public").select("*").order("created_at", { ascending: false }).then(function (result) {
      if (result.error) throw result.error;
      return (result.data || []).map(fromPlayerRow);
    });
  }

  function listRequests() {
    if (!shared) return Promise.resolve(readRequests());
    return client.from("bench_requests_public").select("*").order("created_at", { ascending: false }).then(function (result) {
      if (result.error) throw result.error;
      return (result.data || []).map(fromRequestRow);
    });
  }

  function signup(entry) {
    if (!shared) {
      const saved = readSaved();
      saved.unshift(entry);
      if (!writeSaved(saved)) return Promise.reject(new Error("blocked"));
      rememberMine(entry.id, "");
      return Promise.resolve(entry);
    }
    const token = randomToken();
    return client.rpc("signup_player", {
      p_first_name: entry.firstName,
      p_last_initial: entry.lastInitial,
      p_availability: entry.availability,
      p_strength: entry.strength,
      p_seat: entry.seat,
      p_note: entry.note,
      p_contact: entry.contact,
      p_owner_token: token
    }).then(function (result) {
      if (result.error) throw result.error;
      rememberMine(result.data, token);
      entry.id = result.data;
      return entry;
    });
  }

  function removePlayer(id) {
    if (!shared) {
      writeSaved(readSaved().filter(function (entry) { return entry.id !== id; }));
      writeRequests(readRequests().filter(function (request) { return request.playerId !== id; }));
      forgetMine(id);
      return Promise.resolve();
    }
    return client.rpc("remove_player", { p_id: id, p_owner_token: mineToken(id) }).then(function (result) {
      if (result.error) throw result.error;
      forgetMine(id);
    });
  }

  function addRequest(request) {
    if (!shared) {
      const requests = readRequests();
      requests.unshift(request);
      if (!writeRequests(requests)) return Promise.reject(new Error("blocked"));
      rememberRequest(request.id, "");
      return Promise.resolve(request);
    }
    const token = randomToken();
    return client.rpc("add_request", {
      p_player_id: request.playerId,
      p_team_name: request.teamName,
      p_contact: request.contact,
      p_note: request.note,
      p_request_token: token
    }).then(function (result) {
      if (result.error) throw result.error;
      rememberRequest(result.data, token);
      request.id = result.data;
      return request;
    });
  }

  function setRequestStatus(id, statusName) {
    if (!shared) {
      writeRequests(readRequests().map(function (item) {
        if (item.id === id) item.status = statusName;
        return item;
      }));
      return Promise.resolve();
    }
    const request = { id: id };
    return listRequests().then(function (requests) {
      const found = requests.find(function (item) { return item.id === id; });
      return client.rpc("set_request_status", {
        p_id: id,
        p_status: statusName,
        p_owner_token: found ? mineToken(found.playerId) : ""
      });
    }).then(function (result) {
      if (result.error) throw result.error;
      return request;
    });
  }

  function ownsPlayer(id) {
    return readMine().some(function (item) { return item.id === id; });
  }

  function ownsRequest(id) {
    return readRequestMine().some(function (item) { return item.id === id; });
  }

  function playerContact(id) {
    if (!shared) {
      const entry = readSaved().find(function (item) { return item.id === id; });
      return Promise.resolve(entry ? { name: entry.firstName, contact: entry.contact } : null);
    }
    return listPlayers().then(function (players) {
      const entry = players.find(function (item) { return item.id === id; });
      return client.rpc("player_contact", { p_id: id }).then(function (result) {
        if (result.error) throw result.error;
        if (!result.data || !entry) return null;
        return { name: entry.firstName, contact: result.data };
      });
    });
  }

  function requestContact(id, asPlayer) {
    if (!shared) {
      const request = readRequests().find(function (item) { return item.id === id; });
      if (!request) return Promise.resolve(null);
      if (asPlayer) return Promise.resolve({ name: request.teamName, contact: request.contact });
      return playerContact(request.playerId);
    }
    return listRequests().then(function (requests) {
      const request = requests.find(function (item) { return item.id === id; });
      if (!request) return null;
      if (asPlayer) {
        return client.rpc("approved_team_contact", {
          p_request_id: id,
          p_owner_token: mineToken(request.playerId)
        }).then(function (result) {
          if (result.error) throw result.error;
          return result.data ? { name: request.teamName, contact: result.data } : null;
        });
      }
      return listPlayers().then(function (players) {
        const player = players.find(function (item) { return item.id === request.playerId; });
        return client.rpc("approved_player_contact", {
          p_request_id: id,
          p_request_token: requestToken(id)
        }).then(function (result) {
          if (result.error) throw result.error;
          return result.data ? { name: player ? player.firstName : "Player", contact: result.data } : null;
        });
      });
    });
  }

  function loadBoard() {
    if (!shared) {
      const local = readLocalBoard();
      if (local) return Promise.resolve(local);
      return fetch("data/leaderboard.json").then(function (response) {
        if (!response.ok) throw new Error("missing board");
        return response.json();
      }).then(function (board) {
        return validBoard(board) ? board : exampleBoard();
      }).catch(function () {
        return exampleBoard();
      });
    }
    return client.from("leaderboard").select("board").eq("id", 1).maybeSingle().then(function (result) {
      if (result.error) throw result.error;
      const board = result.data && result.data.board;
      return validBoard(board) ? board : exampleBoard();
    }).catch(function () {
      return exampleBoard();
    });
  }

  function saveBoard(board) {
    if (!shared) return Promise.resolve(writeBoard(board));
    return client.from("leaderboard").upsert({ id: 1, board: board }).then(function (result) {
      if (result.error) throw result.error;
      return true;
    });
  }

  function restoreExamples() {
    if (!shared) {
      try { localStorage.removeItem(BOARD_KEY); } catch (error) {}
      return loadBoard();
    }
    return saveBoard(exampleBoard()).then(function () { return exampleBoard(); });
  }

  function exportHostList() {
    if (!shared) {
      return Promise.resolve({ players: readSaved(), requests: readRequests() });
    }
    return client.rpc("host_bench_export").then(function (result) {
      if (result.error) throw result.error;
      return result.data || { players: [], requests: [] };
    });
  }

  function clearBench() {
    if (!shared) {
      writeSaved([]);
      writeRequests([]);
      writeMine([]);
      writeRequestMine([]);
      return Promise.resolve();
    }
    return client.rpc("host_clear_bench").then(function (result) {
      if (result.error) throw result.error;
    });
  }

  function fromPlayerRow(row) {
    return {
      id: row.id,
      firstName: row.first_name,
      lastInitial: row.last_initial,
      availability: row.availability,
      strength: row.strength,
      seat: row.seat,
      note: row.note,
      created: row.created_at
    };
  }

  function fromRequestRow(row) {
    return {
      id: row.id,
      playerId: row.player_id,
      teamName: row.team_name,
      note: row.note,
      status: row.status,
      created: row.created_at
    };
  }

  function randomToken() {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map(function (byte) { return byte.toString(16).padStart(2, "0"); }).join("");
  }

  function readMine() {
    claimExistingSignups();
    try {
      const parsed = JSON.parse(localStorage.getItem(MINE_KEY) || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed.map(function (item) {
        return typeof item === "string" ? { id: item, token: "" } : item;
      }).filter(function (item) { return item && item.id; });
    } catch (error) {
      return [];
    }
  }

  function writeMine(items) {
    try {
      localStorage.setItem(MINE_KEY, JSON.stringify(items));
      return true;
    } catch (error) {
      return false;
    }
  }

  function rememberMine(id, token) {
    const mine = readMine().filter(function (item) { return item.id !== id; });
    mine.push({ id: id, token: token || "" });
    writeMine(mine);
  }

  function forgetMine(id) {
    writeMine(readMine().filter(function (item) { return item.id !== id; }));
  }

  function mineToken(id) {
    const found = readMine().find(function (item) { return item.id === id; });
    return found ? found.token : "";
  }

  function readRequestMine() {
    try {
      const parsed = JSON.parse(localStorage.getItem(REQUEST_MINE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function writeRequestMine(items) {
    try {
      localStorage.setItem(REQUEST_MINE_KEY, JSON.stringify(items));
      return true;
    } catch (error) {
      return false;
    }
  }

  function rememberRequest(id, token) {
    const mine = readRequestMine().filter(function (item) { return item.id !== id; });
    mine.push({ id: id, token: token || "" });
    writeRequestMine(mine);
  }

  function requestToken(id) {
    const found = readRequestMine().find(function (item) { return item.id === id; });
    return found ? found.token : "";
  }

  function claimExistingSignups() {
    if (localStorage.getItem(MINE_KEY) !== null) return;
    writeMine(readSaved().map(function (entry) { return { id: entry.id, token: "" }; }));
  }

  function readSaved() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function writeSaved(entries) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
      return true;
    } catch (error) {
      return false;
    }
  }

  function readRequests() {
    try {
      const parsed = JSON.parse(localStorage.getItem(REQUEST_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function writeRequests(entries) {
    try {
      localStorage.setItem(REQUEST_KEY, JSON.stringify(entries));
      return true;
    } catch (error) {
      return false;
    }
  }

  function readLocalBoard() {
    try {
      const parsed = JSON.parse(localStorage.getItem(BOARD_KEY) || "null");
      return validBoard(parsed) ? parsed : null;
    } catch (error) {
      return null;
    }
  }

  function writeBoard(board) {
    try {
      localStorage.setItem(BOARD_KEY, JSON.stringify(board));
      return true;
    } catch (error) {
      return false;
    }
  }

  function validBoard(board) {
    return !!(board && Array.isArray(board.nights));
  }

  function exampleBoard() {
    return {
      example: true,
      nights: [
        { id: "2027-01", label: "January", teams: [{ name: "Lane Closers", score: 36, note: "Won the wager" }, { name: "Latimer Regulars", score: 33, note: "Close behind" }, { name: "The Side Order", score: 31, note: "Strong night" }, { name: "No Name Yet", score: 24, note: "Filled in from the bench" }, { name: "Gutter Diplomats", score: 22, note: "Back next month" }] },
        { id: "2027-02", label: "February", teams: [{ name: "Latimer Regulars", score: 38, note: "Won the night" }, { name: "Lane Closers", score: 30, note: "Quiet wager" }, { name: "Vinyl Cousins", score: 29, note: "One-night team" }, { name: "The Side Order", score: 27, note: "Even across the rounds" }, { name: "Gutter Diplomats", score: 21, note: "Back next month" }] },
        { id: "2027-03", label: "March", teams: [{ name: "Gutter Diplomats", score: 35, note: "Won the night" }, { name: "Lane Closers", score: 34, note: "One point behind" }, { name: "Latimer Regulars", score: 28, note: "Solid night" }, { name: "Fourth and Long", score: 26, note: "Visiting team" }, { name: "The Side Order", score: 21, note: "Back next month" }] }
      ]
    };
  }
})();
