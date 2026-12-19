(function () {
  const store = window.SNPJStore;
  let hostReady = false;
  let benchCache = { players: [], requests: [] };

  store.hostSignedIn().then(function (ok) {
    hostReady = !!ok;
    updateSharedCopy();
    initStandings();
    initSignup();
    initHost();
    initBoard();
    initHostBoard();
    watchSharedUpdates();
  });

  function updateSharedCopy() {
    if (!store.shared()) return;
    const hint = document.getElementById("bench-save-hint");
    if (hint) hint.textContent = "Your card goes on the bench for teams to see. Keep this phone or computer if you need to remove the card later.";
    const account = document.getElementById("faq-account");
    if (account) account.textContent = "No. You can read the schedule, the board, and the FAQ without an account. A bench sign-up goes on the public bench. Keep the phone or computer you used if you need to remove that card later.";
    const scores = document.getElementById("faq-scores");
    if (scores) scores.textContent = "The hosts update the board after each night, and those scores show on this site. The names on it now are examples until after the first game in January.";
    const lede = document.querySelector(".page-hero .lede");
    if (lede && document.getElementById("host-form")) {
      lede.textContent = "This page is for the people running trivia. Sign in to review the bench and update the leaderboard.";
    }
    const gateHeading = document.querySelector("#host-gate h2");
    if (gateHeading) gateHeading.textContent = "Host sign-in";
    const reviewHeading = document.querySelector("#host-review h2");
    if (reviewHeading) reviewHeading.textContent = "Bench";
    const reviewNote = document.querySelector("#host-review .measure");
    if (reviewNote) reviewNote.textContent = "This is the public bench. Teams and players still contact each other from the cards. You can look at the list without matching anyone up.";
    const toolsNote = document.querySelector("#host-tools p");
    if (toolsNote) toolsNote.textContent = "Copy the host list if you want the names and contacts in one place. Clearing the bench removes the public sign-ups and requests.";
    const clearButton = document.getElementById("clear-bench");
    if (clearButton) clearButton.textContent = "Clear the bench";
    const boardNote = document.querySelector("#host-board .measure");
    if (boardNote) boardNote.textContent = "Choose a night, enter each team and score, then save. Year totals add those nights together. Saved scores show on the public leaderboard.";
  }

  function initStandings() {
    bindStandings(document.querySelector("[data-standings]"));
  }

  function bindStandings(root) {
    if (!root) return;
    const buttons = Array.from(root.querySelectorAll("[data-night]"));
    const boards = Array.from(root.querySelectorAll("[data-board]"));

    function show(id) {
      boards.forEach(function (board) {
        board.hidden = id !== "all" && board.getAttribute("data-board") !== id;
      });
      buttons.forEach(function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-night") === id ? "true" : "false");
      });
    }

    buttons.forEach(function (button) {
      button.addEventListener("click", function () {
        show(button.getAttribute("data-night"));
      });
    });
  }

  function initSignup() {
    const form = document.getElementById("bench-form");
    const board = document.getElementById("bench-board");
    if (!board) return;

    const openList = document.getElementById("open-bench");
    const askList = document.getElementById("ask-bench");
    const openEmpty = document.getElementById("open-empty");
    const askEmpty = document.getElementById("ask-empty");
    const status = document.getElementById("signup-status");
    const copyButton = document.getElementById("copy-host");
    const clearButton = document.getElementById("clear-bench");
    const requestForm = document.getElementById("request-form");
    const requestPlayerId = document.getElementById("request-player-id");
    const requestHeading = document.getElementById("request-heading");

    refreshBench();

    if (form) form.addEventListener("submit", function (event) {
      event.preventDefault();
      const first = document.getElementById("first-name");
      const initial = document.getElementById("last-initial");
      const contact = document.getElementById("contact");
      const note = document.getElementById("note");
      const invalid = [
        check(first, first.value.trim().length > 0 && first.value.trim().length <= 40, "Enter a first name."),
        check(initial, /^[\p{L}]$/u.test(initial.value.trim()), "Enter one initial."),
        check(contact, validContact(contact.value), "Enter a phone number or an email a team can use."),
        check(note, note.value.trim().length <= 140, "Keep the note to 140 characters.")
      ].find(Boolean);

      if (invalid) {
        invalid.focus();
        return;
      }

      const entry = {
        id: String(Date.now()),
        firstName: first.value.trim(),
        lastInitial: initial.value.trim().toLocaleUpperCase(),
        contact: contact.value.trim(),
        availability: document.getElementById("availability").value,
        strength: document.getElementById("strength").value,
        seat: (form.querySelector('input[name="seat"]:checked') || {}).value || "open",
        note: note.value.trim(),
        created: new Date().toISOString()
      };

      store.signup(entry).then(function () {
        form.reset();
        clearErrors();
        return refreshBench();
      }).then(function () {
        setStatus(entry.seat === "ask"
          ? entry.firstName + " is waiting for a team to ask. You approve requests on this card, then you can text or email each other."
          : entry.firstName + " is open to any team. A team can text or email you from the Contact button.");
        status.focus();
      }).catch(function () {
        setStatus("The bench could not save that card. Call the lodge at (724) 745-9860 and they can write your name down.");
      });
    });

    board.addEventListener("click", function (event) {
      const remove = event.target.closest("[data-remove]");
      if (remove) {
        const id = remove.getAttribute("data-remove");
        if (!canRemove(id)) {
          setStatus("Only the person who signed up, or a trivia host, can remove this card.");
          return;
        }
        store.removePlayer(id).then(function () {
          if (requestPlayerId.value === id) hideRequestForm();
          return refreshBench();
        }).then(function () {
          setStatus("Removed from the bench.");
        }).catch(function () {
          setStatus("Only the person who signed up, or a trivia host, can remove this card.");
        });
        return;
      }

      const approve = event.target.closest("[data-approve]");
      const decline = event.target.closest("[data-decline]");
      if (approve || decline) {
        const requestId = (approve || decline).getAttribute(approve ? "data-approve" : "data-decline");
        setRequestStatus(requestId, approve ? "approved" : "declined");
        return;
      }

      const contactButton = event.target.closest("[data-contact]");
      if (contactButton) {
        openContact(contactButton);
        return;
      }

      const request = event.target.closest("[data-request]");
      if (!request) return;
      const card = request.closest("[data-player-id]");
      if (!card) return;
      requestPlayerId.value = card.getAttribute("data-player-id");
      requestHeading.textContent = "Ask " + card.getAttribute("data-player-name") + " to join your team";
      requestForm.hidden = false;
      document.getElementById("team-name").focus();
      requestForm.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });

    requestForm.addEventListener("submit", function (event) {
      event.preventDefault();
      const team = document.getElementById("team-name");
      const contact = document.getElementById("team-contact");
      const note = document.getElementById("team-note");
      const invalid = [
        check(team, team.value.trim().length > 0 && team.value.trim().length <= 60, "Enter your team name."),
        check(contact, validContact(contact.value), "Enter a phone number or an email the player can use."),
        check(note, note.value.trim().length <= 140, "Keep the note to 140 characters.")
      ].find(Boolean);
      if (invalid) {
        invalid.focus();
        return;
      }
      const playerId = requestPlayerId.value;
      const card = board.querySelector('[data-player-id="' + cssEscape(playerId) + '"]');
      store.addRequest({
        id: String(Date.now()),
        playerId: playerId,
        playerName: card ? card.getAttribute("data-player-name") : "Player",
        teamName: team.value.trim(),
        contact: contact.value.trim(),
        note: note.value.trim(),
        status: "pending",
        created: new Date().toISOString()
      }).then(function () {
        requestForm.reset();
        clearRequestErrors();
        hideRequestForm();
        return refreshBench();
      }).then(function () {
        setStatus("Request sent. They can approve it on this card, and then you can text or email each other.");
        status.focus();
      }).catch(function () {
        setStatus("The request could not be saved. Tell the host at the hall and they can write it down.");
      });
    });

    document.getElementById("contact-message").addEventListener("input", function () {
      const panel = document.getElementById("contact-panel");
      if (panel.hidden || !panel.dataset.contactValue) return;
      applyContactLinks({ name: panel.dataset.contactName, contact: panel.dataset.contactValue }, this.value);
    });
    document.getElementById("contact-close").addEventListener("click", function () {
      document.getElementById("contact-panel").hidden = true;
    });

    window.SNPJ = {
      contact: function (button) { openContact(button); },
      ask: function (button) {
        const card = button.closest("[data-player-id]");
        if (!card) return;
        requestPlayerId.value = card.getAttribute("data-player-id");
        requestHeading.textContent = "Ask " + card.getAttribute("data-player-name") + " to join your team";
        requestForm.hidden = false;
        document.getElementById("team-name").focus();
      },
      approve: function (id) { setRequestStatus(id, "approved"); },
      decline: function (id) { setRequestStatus(id, "declined"); },
      refresh: refreshBench
    };

    document.getElementById("cancel-request").addEventListener("click", function () {
      requestForm.reset();
      clearRequestErrors();
      hideRequestForm();
    });

    if (copyButton) copyButton.addEventListener("click", function () {
      store.exportHostList().then(function (data) {
        const saved = data.players || [];
        const requests = data.requests || [];
        const lines = ["SNPJ Lodge 138 trivia bench"];
        if (!saved.length) lines.push("No one is on the bench yet.");
        saved.forEach(function (entry) {
          lines.push(
            [entry.firstName + " " + entry.lastInitial + ".", entry.contact, entry.availability, entry.strength, entry.note]
              .filter(Boolean)
              .join(" | ")
          );
        });
        lines.push("", "Team requests");
        if (!requests.length) lines.push("No team requests yet.");
        requests.forEach(function (request) {
          lines.push(
            [request.teamName, request.contact, "wants " + (request.playerName || "a player"), request.note]
              .filter(Boolean)
              .join(" | ")
          );
        });
        const text = lines.join("\n");
        return copyText(text).then(function (ok) {
          setStatus(ok ? "Host list copied. It includes contacts and team requests." : "Copy failed. Select the list in the box below.");
          if (!ok) showExport(text);
        });
      }).catch(function () {
        setStatus("The host list could not be copied.");
      });
    });

    if (clearButton) clearButton.addEventListener("click", function () {
      store.listPlayers().then(function (players) {
        return store.listRequests().then(function (requests) {
          if (!players.length && !requests.length) {
            setStatus("There are no bench sign-ups or team requests to clear.");
            return;
          }
          const prompt = store.shared()
            ? "Clear every bench sign-up and team request from the public site?"
            : "Clear sign-ups and team requests saved in this browser?";
          if (!window.confirm(prompt)) return;
          return store.clearBench().then(function () {
            hideRequestForm();
            return refreshBench();
          }).then(function () {
            setStatus("Bench sign-ups and team requests were cleared.");
          });
        });
      }).catch(function () {
        setStatus("The bench could not be cleared.");
      });
    });

    document.addEventListener("snpj-host-unlocked", function () {
      hostReady = true;
      refreshBench();
    });
    document.addEventListener("snpj-bench-refresh", refreshBench);

    function refreshBench() {
      return Promise.all([store.listPlayers(), store.listRequests()]).then(function (result) {
        benchCache = { players: result[0], requests: result[1] };
        renderSaved();
      }).catch(function () {
        setStatus("The bench could not be loaded.");
      });
    }

    function renderSaved() {
      openList.replaceChildren();
      askList.replaceChildren();
      benchCache.players.forEach(function (entry) {
        const item = card(entry);
        if (entry.seat === "ask") askList.appendChild(item);
        else openList.appendChild(item);
      });
      openEmpty.hidden = openList.children.length > 0;
      askEmpty.hidden = askList.children.length > 0;
      paintRequestLines();
    }

    function paintRequestLines() {
      board.querySelectorAll("[data-requests-for]").forEach(function (line) {
        const playerId = line.getAttribute("data-requests-for");
        line.replaceChildren();
        benchCache.requests.filter(function (request) {
          return request.playerId === playerId && request.status !== "declined";
        }).forEach(function (request) {
          const row = document.createElement("p");
          if (request.status === "approved") {
            row.textContent = request.teamName + " is approved.";
            if (canSeeApprovedContact(request)) {
              const contact = document.createElement("button");
              contact.type = "button";
              contact.className = "button";
              contact.setAttribute("data-contact", "request:" + request.id);
              contact.setAttribute("onclick", "SNPJ.contact(this)");
              contact.textContent = store.ownsPlayer(playerId) || hostUnlocked()
                ? "Contact " + request.teamName
                : "Contact player";
              row.append(" ", contact);
            }
          } else {
            row.textContent = request.teamName + " asked to add you.";
            if (canManagePlayer(playerId)) {
              const approve = document.createElement("button");
              approve.type = "button";
              approve.className = "button";
              approve.setAttribute("data-approve", request.id);
              approve.textContent = "Approve";
              approve.setAttribute("onclick", "SNPJ.approve(this.getAttribute('data-approve'))");
              const decline = document.createElement("button");
              decline.type = "button";
              decline.className = "button button-secondary";
              decline.setAttribute("data-decline", request.id);
              decline.textContent = "No thanks";
              decline.setAttribute("onclick", "SNPJ.decline(this.getAttribute('data-decline'))");
              row.append(" ", approve, " ", decline);
            }
          }
          line.appendChild(row);
        });
      });
    }

    function openContact(button) {
      const panel = document.getElementById("contact-panel");
      const heading = document.getElementById("contact-heading");
      const note = document.getElementById("contact-note");
      const key = button.getAttribute("data-contact");
      const message = document.getElementById("contact-message");
      contactTarget(key).then(function (target) {
        if (!target) {
          setStatus("That contact is not available on this phone or computer.");
          return;
        }
        panel.hidden = false;
        panel.dataset.contactKey = key;
        panel.dataset.contactName = target.name;
        panel.dataset.contactValue = target.contact;
        heading.textContent = "Contact " + target.name;
        note.textContent = "This opens your text or email app. The address is not printed on the card.";
        applyContactLinks(target, message.value);
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }).catch(function () {
        setStatus("That contact is not available on this phone or computer.");
      });
    }

    function contactTarget(key) {
      if (key.indexOf("request:") === 0) {
        const requestId = key.slice(8);
        const request = benchCache.requests.find(function (item) { return item.id === requestId; });
        const asPlayer = !!(request && (store.ownsPlayer(request.playerId) || hostUnlocked()));
        return store.requestContact(requestId, asPlayer);
      }
      return store.playerContact(key);
    }

    function applyContactLinks(target, message) {
      const text = document.getElementById("contact-text");
      const email = document.getElementById("contact-email");
      const links = messageLinks(target.contact, message, target.name);
      text.hidden = !links.sms;
      email.hidden = !links.email;
      if (links.sms) text.href = links.sms;
      if (links.email) email.href = links.email;
    }

    function setRequestStatus(id, statusName) {
      store.setRequestStatus(id, statusName).then(function () {
        return refreshBench();
      }).then(function () {
        setStatus(statusName === "approved" ? "Approved. Use Contact to text or email each other." : "Request declined.");
      }).catch(function () {
        setStatus("Only the person who signed up, or a trivia host, can answer this request.");
      });
    }

    function hideRequestForm() {
      requestForm.hidden = true;
      requestPlayerId.value = "";
    }

    function clearRequestErrors() {
      requestForm.querySelectorAll("[aria-invalid]").forEach(function (input) {
        input.removeAttribute("aria-invalid");
      });
      requestForm.querySelectorAll(".field-error").forEach(function (error) {
        error.hidden = true;
        error.textContent = "";
      });
    }

    function card(entry) {
      const item = document.createElement("li");
      const playerName = entry.firstName + " " + entry.lastInitial + ".";
      item.className = "bench-card";
      item.setAttribute("data-player-id", entry.id);
      item.setAttribute("data-player-name", playerName);
      const name = document.createElement("p");
      name.className = "bench-name";
      name.textContent = playerName;
      const meta = document.createElement("p");
      meta.textContent = entry.availability;
      item.append(name, meta);
      if (entry.note) {
        const note = document.createElement("p");
        note.textContent = entry.note;
        item.appendChild(note);
      }
      const when = document.createElement("p");
      when.className = "fine";
      when.textContent = "Saved " + new Date(entry.created).toLocaleDateString(undefined, { month: "short", day: "numeric" });
      const seat = document.createElement("p");
      seat.textContent = entry.seat === "ask" ? "Ask first · " + entry.strength : "Open to any team · " + entry.strength;
      item.appendChild(seat);
      if (entry.seat === "ask") {
        const request = document.createElement("button");
        request.type = "button";
        request.className = "button";
        request.setAttribute("data-request", entry.id);
        request.textContent = "Request " + entry.firstName;
        request.setAttribute("onclick", "SNPJ.ask(this)");
        const requests = document.createElement("div");
        requests.className = "request-line";
        requests.setAttribute("data-requests-for", entry.id);
        item.append(request, requests);
      } else {
        const contact = document.createElement("button");
        contact.type = "button";
        contact.className = "button";
        contact.setAttribute("data-contact", entry.id);
        contact.textContent = "Contact " + entry.firstName;
        contact.setAttribute("onclick", "SNPJ.contact(this)");
        item.appendChild(contact);
      }
      item.appendChild(when);
      if (canRemove(entry.id)) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.setAttribute("data-remove", entry.id);
        remove.textContent = "Remove";
        remove.setAttribute("aria-label", "Remove " + playerName + " from the bench");
        item.appendChild(remove);
      }
      return item;
    }

    function canRemove(id) {
      return hostUnlocked() || store.ownsPlayer(id);
    }

    function canManagePlayer(id) {
      return !store.shared() || hostUnlocked() || store.ownsPlayer(id);
    }

    function canSeeApprovedContact(request) {
      return !store.shared() || hostUnlocked() || store.ownsPlayer(request.playerId) || store.ownsRequest(request.id);
    }

    function check(input, ok, message) {
      const error = document.getElementById(input.id + "-error");
      const hint = input.getAttribute("data-hint");
      if (ok) {
        input.removeAttribute("aria-invalid");
        if (hint) input.setAttribute("aria-describedby", hint);
        else input.removeAttribute("aria-describedby");
        error.hidden = true;
        error.textContent = "";
        return null;
      }
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", hint ? hint + " " + error.id : error.id);
      error.hidden = false;
      error.textContent = message;
      return input;
    }

    function clearErrors() {
      if (!form) return;
      form.querySelectorAll("input, select, textarea").forEach(function (input) {
        input.removeAttribute("aria-invalid");
        const hint = input.getAttribute("data-hint");
        if (hint) input.setAttribute("aria-describedby", hint);
        else input.removeAttribute("aria-describedby");
      });
      form.querySelectorAll(".field-error").forEach(function (error) {
        error.hidden = true;
        error.textContent = "";
      });
    }

    function setStatus(message) {
      status.hidden = false;
      status.textContent = message;
    }
  }

  function validContact(value) {
    const text = value.trim();
    const digits = text.replace(/\D/g, "");
    return (text.includes("@") && text.includes(".")) || digits.length >= 7;
  }

  function messageLinks(contact, message, name) {
    const body = (message || "").trim() || ("Hi " + name + ", we have a seat for trivia at SNPJ Lodge 138.");
    if (String(contact).indexOf("@") !== -1) {
      return {
        email: "mailto:" + contact + "?subject=" + encodeURIComponent("SNPJ Lodge 138 trivia") + "&body=" + encodeURIComponent(body)
      };
    }
    let digits = String(contact).replace(/\D/g, "");
    if (digits.length === 10) digits = "1" + digits;
    return { sms: "sms:+" + digits + "?&body=" + encodeURIComponent(body) };
  }

  function cssEscape(value) {
    if (window.CSS && CSS.escape) return CSS.escape(value);
    return String(value).replace(/"/g, '\\"');
  }

  function hostUnlocked() {
    return hostReady;
  }

  function initHost() {
    const gate = document.getElementById("host-gate");
    const tools = document.getElementById("host-tools");
    const review = document.getElementById("host-review");
    if (!gate || !tools) return;
    const form = document.getElementById("host-form");
    const status = document.getElementById("host-status");
    const codeFields = document.getElementById("host-code-fields");
    const loginFields = document.getElementById("host-login-fields");
    const signOut = document.getElementById("host-sign-out");

    if (store.shared()) {
      if (codeFields) codeFields.hidden = true;
      if (loginFields) loginFields.hidden = false;
      const code = document.getElementById("host-code");
      if (code) code.required = false;
      const username = document.getElementById("host-username");
      const password = document.getElementById("host-password");
      if (username) username.required = true;
      if (password) password.required = true;
    }

    function unlock() {
      hostReady = true;
      gate.hidden = true;
      tools.hidden = false;
      if (review) review.hidden = false;
      const boardTools = document.getElementById("host-board");
      if (boardTools) boardTools.hidden = false;
      if (signOut) signOut.hidden = false;
      document.dispatchEvent(new Event("snpj-host-unlocked"));
    }

    if (hostReady) unlock();

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      const username = document.getElementById("host-username");
      const password = document.getElementById("host-password");
      const code = document.getElementById("host-code");
      store.signIn(
        username ? username.value.trim() : "",
        password ? password.value : "",
        code ? code.value : ""
      ).then(function () {
        unlock();
        const heading = tools.querySelector("h2");
        if (heading) heading.focus();
      }).catch(function (error) {
        status.hidden = false;
        status.textContent = error.message || "Those host details did not match.";
        if (store.shared() && username) username.focus();
        else if (code) code.focus();
      });
    });

    if (signOut) signOut.addEventListener("click", function () {
      store.signOut().then(function () {
        window.location.reload();
      });
    });
  }

  function initBoard() {
    const standings = document.querySelector("[data-standings]");
    const home = document.getElementById("home-podium");
    if (!standings && !home) return;
    refreshBoard();
    document.addEventListener("snpj-board-refresh", refreshBoard);

    function refreshBoard() {
      store.loadBoard().then(function (board) {
        if (standings) renderStandings(standings, board);
        if (home) renderHomeBoard(board);
      });
    }
  }

  function initHostBoard() {
    const root = document.getElementById("host-board");
    if (!root) return;
    const nightSelect = document.getElementById("board-night");
    const rows = document.getElementById("board-rows");
    const status = document.getElementById("board-status");
    let board = null;

    fillNightChoices(nightSelect);

    function setBoardStatus(message) {
      status.hidden = false;
      status.textContent = message;
      status.focus();
    }

    function paintRows(nightId) {
      const night = board.nights.find(function (item) { return item.id === nightId; });
      const teams = night ? night.teams : [];
      rows.replaceChildren();
      (teams.length ? teams : [{ name: "", score: "", note: "" }, { name: "", score: "", note: "" }, { name: "", score: "", note: "" }]).forEach(function (team) {
        rows.appendChild(scoreRow(team));
      });
    }

    function start() {
      if (!hostUnlocked()) return;
      store.loadBoard().then(function (loaded) {
        board = loaded;
        paintRows(nightSelect.value);
      });
    }

    nightSelect.addEventListener("change", function () {
      if (board) paintRows(nightSelect.value);
    });
    document.getElementById("add-board-row").addEventListener("click", function () {
      rows.appendChild(scoreRow({ name: "", score: "", note: "" }));
      rows.lastElementChild.querySelector("input").focus();
    });
    document.getElementById("save-board").addEventListener("click", function () {
      if (!hostUnlocked() || !board) return;
      const teams = readScoreRows(rows);
      if (!teams.length) {
        setBoardStatus("Add at least one team and score for this night.");
        return;
      }
      const invalid = teams.find(function (team) {
        return !team.name || team.score === "" || Number(team.score) < 0 || Number(team.score) > 40;
      });
      if (invalid) {
        setBoardStatus("Each team needs a name and a score from 0 to 40.");
        return;
      }
      const nightId = nightSelect.value;
      const label = nightSelect.options[nightSelect.selectedIndex].textContent;
      const next = {
        example: false,
        nights: board.example ? [] : board.nights.filter(function (night) { return night.id !== nightId; })
      };
      next.nights.push({
        id: nightId,
        label: label,
        teams: teams.map(function (team) {
          return { name: team.name, score: Number(team.score), note: team.note };
        }).sort(function (a, b) { return b.score - a.score || a.name.localeCompare(b.name); })
      });
      next.nights.sort(function (a, b) { return a.id.localeCompare(b.id); });
      store.saveBoard(next).then(function () {
        board = next;
        paintRows(nightId);
        setBoardStatus(store.shared()
          ? label + " is saved. The public leaderboard will show these scores."
          : label + " is saved on this browser. Download the board file when you want those scores on the public site.");
      }).catch(function () {
        setBoardStatus("The leaderboard could not be saved. Try again.");
      });
    });
    document.getElementById("download-board").addEventListener("click", function () {
      if (!hostUnlocked() || !board) return;
      const blob = new Blob([JSON.stringify(board, null, 2)], { type: "application/json" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "leaderboard.json";
      link.click();
      URL.revokeObjectURL(link.href);
      setBoardStatus("Board file downloaded.");
    });
    document.getElementById("restore-examples").addEventListener("click", function () {
      if (!hostUnlocked()) return;
      store.restoreExamples().then(function (loaded) {
        board = loaded;
        paintRows(nightSelect.value);
        setBoardStatus(store.shared()
          ? "The example board is back on the public site."
          : "The example board is back on this browser.");
      }).catch(function () {
        setBoardStatus("The example board could not be restored.");
      });
    });

    document.addEventListener("snpj-host-unlocked", start);
    start();
  }

  function watchSharedUpdates() {
    if (!store.shared()) return;
    window.setInterval(function () {
      document.dispatchEvent(new Event("snpj-bench-refresh"));
      document.dispatchEvent(new Event("snpj-board-refresh"));
    }, 20000);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      document.dispatchEvent(new Event("snpj-bench-refresh"));
      document.dispatchEvent(new Event("snpj-board-refresh"));
    });
  }

  function fillNightChoices(select) {
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    for (let year = 2027; year <= 2028; year += 1) {
      months.forEach(function (month, index) {
        const option = document.createElement("option");
        option.value = year + "-" + String(index + 1).padStart(2, "0");
        option.textContent = month + " " + year;
        select.appendChild(option);
      });
    }
  }

  function scoreRow(team) {
    const row = document.createElement("div");
    row.className = "score-row";
    row.innerHTML = '<label>Team<input maxlength="60" value=""></label><label>Score<input type="number" min="0" max="40" inputmode="numeric"></label><label>Note<input maxlength="80"></label><button class="button button-secondary" type="button">Remove</button>';
    const inputs = row.querySelectorAll("input");
    inputs[0].value = team.name || "";
    inputs[1].value = team.score === 0 || team.score ? team.score : "";
    inputs[2].value = team.note || "";
    row.querySelector("button").addEventListener("click", function () {
      row.remove();
    });
    return row;
  }

  function readScoreRows(rows) {
    return Array.from(rows.querySelectorAll(".score-row")).map(function (row) {
      const inputs = row.querySelectorAll("input");
      return {
        name: inputs[0].value.trim(),
        score: inputs[1].value.trim(),
        note: inputs[2].value.trim()
      };
    }).filter(function (team) {
      return team.name || team.score || team.note;
    });
  }

  function yearTotals(board) {
    const totals = {};
    board.nights.forEach(function (night) {
      night.teams.forEach(function (team) {
        const key = team.name.toLocaleLowerCase();
        if (!totals[key]) totals[key] = { name: team.name, nights: 0, points: 0 };
        totals[key].nights += 1;
        totals[key].points += Number(team.score) || 0;
      });
    });
    return Object.keys(totals).map(function (key) { return totals[key]; }).sort(function (a, b) {
      return b.points - a.points || a.name.localeCompare(b.name);
    });
  }

  function renderStandings(root, board) {
    const example = !!board.example;
    const lede = document.getElementById("board-lede");
    if (lede) {
      lede.textContent = example
        ? "Trivia is every month unless we post a change. Teams that come back through the year play a championship game at the end of the year. The teams below are examples until after the first game in January."
        : "Trivia is every month unless we post a change. Teams that come back through the year play a championship game at the end of the year.";
    }
    const switcher = document.createElement("div");
    switcher.className = "switch";
    switcher.setAttribute("role", "group");
    switcher.setAttribute("aria-label", "Choose a board");
    const choices = [{ id: "all", label: "All" }, { id: "year", label: "Year" }].concat(board.nights.map(function (night) {
      return { id: night.id, label: night.label };
    }));
    choices.forEach(function (choice, index) {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("data-night", choice.id);
      button.setAttribute("aria-pressed", index === 0 ? "true" : "false");
      button.textContent = choice.label;
      switcher.appendChild(button);
    });
    const list = document.createElement("div");
    list.appendChild(yearArticle(board, example));
    board.nights.forEach(function (night) {
      list.appendChild(nightArticle(night, example));
    });
    root.replaceChildren(switcher, list);
    bindStandings(root);
  }

  function yearArticle(board, example) {
    const totals = yearTotals(board);
    const article = document.createElement("article");
    article.className = "board";
    article.setAttribute("data-board", "year");
    const heading = document.createElement("h2");
    heading.textContent = "Year totals ";
    if (example) heading.appendChild(exampleFlag());
    const note = document.createElement("p");
    note.textContent = "These points add up each monthly night. They show who is in the running before the championship game at the end of the year.";
    article.append(heading, note);
    if (totals.length) article.appendChild(podium(totals.slice(0, 3), "points"));
    article.appendChild(yearTable(totals, example));
    return article;
  }

  function nightArticle(night, example) {
    const article = document.createElement("article");
    article.className = "board";
    article.setAttribute("data-board", night.id);
    const heading = document.createElement("h2");
    heading.textContent = night.label + " ";
    if (example) heading.appendChild(exampleFlag());
    article.appendChild(heading);
    article.appendChild(nightTable(night, example));
    return article;
  }

  function exampleFlag() {
    const flag = document.createElement("span");
    flag.className = "flag";
    flag.textContent = "Example";
    return flag;
  }

  function podium(teams, scoreKey) {
    const list = document.createElement("ol");
    list.className = "podium";
    teams.forEach(function (team, index) {
      const item = document.createElement("li");
      item.innerHTML = '<span class="place"></span><strong></strong><span class="score"></span>';
      item.querySelector(".place").textContent = String(index + 1);
      item.querySelector("strong").textContent = team.name;
      item.querySelector(".score").textContent = String(team[scoreKey]);
      list.appendChild(item);
    });
    return list;
  }

  function yearTable(totals, example) {
    const table = document.createElement("table");
    const caption = document.createElement("caption");
    caption.textContent = example
      ? "Example year totals. Points are the sum of the three sample nights. A single night is scored out of 40."
      : "Year totals. Points are the sum of each monthly night.";
    table.appendChild(caption);
    table.innerHTML += "<thead><tr><th scope=\"col\">Place</th><th scope=\"col\">Team</th><th scope=\"col\">Nights</th><th class=\"num\" scope=\"col\">Points</th></tr></thead>";
    const body = document.createElement("tbody");
    totals.forEach(function (team, index) {
      const row = document.createElement("tr");
      row.innerHTML = "<td class=\"rank\"></td><td></td><td></td><td class=\"num\"></td>";
      row.children[0].textContent = String(index + 1);
      row.children[1].textContent = team.name;
      row.children[2].textContent = String(team.nights);
      row.children[3].textContent = String(team.points);
      body.appendChild(row);
    });
    table.appendChild(body);
    return table;
  }

  function nightTable(night, example) {
    const table = document.createElement("table");
    const caption = document.createElement("caption");
    caption.textContent = example ? "Example " + night.label + " night, out of 40." : night.label + " night, out of 40.";
    table.appendChild(caption);
    table.innerHTML += "<thead><tr><th scope=\"col\">Place</th><th scope=\"col\">Team</th><th class=\"num\" scope=\"col\">Score</th><th scope=\"col\">Note</th></tr></thead>";
    const body = document.createElement("tbody");
    night.teams.slice().sort(function (a, b) { return b.score - a.score || a.name.localeCompare(b.name); }).forEach(function (team, index) {
      const row = document.createElement("tr");
      row.innerHTML = "<td class=\"rank\"></td><td></td><td class=\"num\"></td><td></td>";
      row.children[0].textContent = String(index + 1);
      row.children[1].textContent = team.name;
      row.children[2].textContent = String(team.score);
      row.children[3].textContent = team.note || "";
      body.appendChild(row);
    });
    table.appendChild(body);
    return table;
  }

  function renderHomeBoard(board) {
    const list = document.getElementById("home-podium");
    const note = document.getElementById("home-board-note");
    const totals = yearTotals(board).slice(0, 3);
    list.replaceChildren();
    totals.forEach(function (team, index) {
      const item = document.createElement("li");
      item.innerHTML = '<span class="place"></span><strong></strong><span class="score"></span><span></span>';
      item.querySelector(".place").textContent = String(index + 1);
      item.querySelector("strong").textContent = team.name;
      item.querySelector(".score").textContent = String(team.points);
      item.lastElementChild.textContent = board.example ? team.nights + " example nights" : team.nights + (team.nights === 1 ? " night" : " nights");
      list.appendChild(item);
    });
    if (note) {
      note.textContent = board.example
        ? "These scores are examples until after the first game in January. Trivia is every month unless we post a change. Teams that come back through the year play a championship game at the end of the year."
        : "These are the year totals so far. Trivia is every month unless we post a change. Teams that come back through the year play a championship game at the end of the year.";
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return false; });
    }
    return Promise.resolve(false);
  }

  function showExport(text) {
    let box = document.getElementById("host-export");
    if (!box) return;
    box.hidden = false;
    box.value = text;
    box.focus();
    box.select();
  }
})();
