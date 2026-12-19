(function () {
  const STORAGE_KEY = "snpj138-trivia-bench";
  const REQUEST_KEY = "snpj138-trivia-requests";
  const MINE_KEY = "snpj138-trivia-mine";

  initStandings();
  initSignup();
  initHost();

  function initStandings() {
    const root = document.querySelector("[data-standings]");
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

    renderSaved();
    paintRequestLines();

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

      const saved = readSaved();
      saved.unshift(entry);
      if (!writeSaved(saved)) {
        setStatus("This browser blocked the save. Call the lodge at (724) 745-9860 and they can write your name down.");
        return;
      }

      rememberMine(entry.id);
      form.reset();
      clearErrors();
      renderSaved();
      setStatus(entry.seat === "ask"
        ? entry.firstName + " is waiting for a team to ask. You approve requests on this card, then you can text or email each other."
        : entry.firstName + " is open to any team. A team can text or email you from the Contact button.");
      status.focus();
    });

    board.addEventListener("click", function (event) {
      const remove = event.target.closest("[data-remove]");
      if (remove) {
        const id = remove.getAttribute("data-remove");
        if (!canRemove(id)) {
          setStatus("Only the person who signed up, or a trivia host, can remove this card.");
          return;
        }
        writeSaved(readSaved().filter(function (entry) { return entry.id !== id; }));
        writeRequests(readRequests().filter(function (request) { return request.playerId !== id; }));
        forgetMine(id);
        if (requestPlayerId.value === id) hideRequestForm();
        renderSaved();
        paintRequestLines();
        setStatus("Removed from the bench.");
        return;
      }

      const approve = event.target.closest("[data-approve]");
      const decline = event.target.closest("[data-decline]");
      if (approve || decline) {
        const requestId = (approve || decline).getAttribute(approve ? "data-approve" : "data-decline");
        const requests = readRequests().map(function (item) {
          if (item.id !== requestId) return item;
          item.status = approve ? "approved" : "declined";
          return item;
        });
        writeRequests(requests);
        renderSaved();
        setStatus(approve ? "Approved. Use Contact to text or email each other." : "Request declined.");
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
      const requests = readRequests();
      requests.unshift({
        id: String(Date.now()),
        playerId: playerId,
        playerName: card ? card.getAttribute("data-player-name") : "Player",
        teamName: team.value.trim(),
        contact: contact.value.trim(),
        note: note.value.trim(),
        status: "pending",
        created: new Date().toISOString()
      });
      if (!writeRequests(requests)) {
        setStatus("This browser blocked the request. Tell the host at the hall and they can write it down.");
        return;
      }
      requestForm.reset();
      clearRequestErrors();
      hideRequestForm();
      paintRequestLines();
      setStatus("Request sent. They can approve it on this card, and then you can text or email each other.");
      status.focus();
    });

    document.getElementById("contact-message").addEventListener("input", function () {
      const panel = document.getElementById("contact-panel");
      const key = panel.dataset.contactKey || "";
      if (panel.hidden) return;
      applyContactLinks(contactTarget(key), this.value);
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
      decline: function (id) { setRequestStatus(id, "declined"); }
    };

    document.getElementById("cancel-request").addEventListener("click", function () {
      requestForm.reset();
      clearRequestErrors();
      hideRequestForm();
    });

    if (copyButton) copyButton.addEventListener("click", function () {
      const saved = readSaved();
      const requests = readRequests();
      const lines = ["SNPJ Lodge 138 trivia bench"];
      if (!saved.length) lines.push("No sign-ups saved on this browser yet.");
      saved.forEach(function (entry) {
        lines.push(
          [entry.firstName + " " + entry.lastInitial + ".", entry.contact, entry.availability, entry.strength, entry.note]
            .filter(Boolean)
            .join(" | ")
        );
      });
      lines.push("", "Team requests");
      if (!requests.length) lines.push("No team requests saved on this browser yet.");
      requests.forEach(function (request) {
        lines.push(
          [request.teamName, request.contact, "wants " + request.playerName, request.note]
            .filter(Boolean)
            .join(" | ")
        );
      });
      const text = lines.join("\n");
      copyText(text).then(function (ok) {
        setStatus(ok ? "Host list copied. It includes contacts and team requests." : "Copy failed. Select the list in the box below.");
        if (!ok) showExport(text);
      });
    });

    if (clearButton) clearButton.addEventListener("click", function () {
      if (!readSaved().length && !readRequests().length) {
        setStatus("There are no saved sign-ups or team requests on this browser.");
        return;
      }
      if (!window.confirm("Clear sign-ups and team requests saved in this browser?")) return;
      writeSaved([]);
      writeRequests([]);
      writeMine([]);
      hideRequestForm();
      renderSaved();
      paintRequestLines();
      setStatus("Saved sign-ups and team requests were cleared on this browser.");
    });

    document.addEventListener("snpj-host-unlocked", function () {
      renderSaved();
    });

    function renderSaved() {
      claimExistingSignups();
      const saved = readSaved();
      openList.replaceChildren();
      askList.replaceChildren();
      saved.forEach(function (entry) {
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
        readRequests().filter(function (request) {
          return request.playerId === playerId && request.status !== "declined";
        }).forEach(function (request) {
          const row = document.createElement("p");
          if (request.status === "approved") {
            row.textContent = request.teamName + " is approved.";
            const contact = document.createElement("button");
            contact.type = "button";
            contact.className = "button";
            contact.setAttribute("data-contact", "request:" + request.id);
            contact.setAttribute("onclick", "SNPJ.contact(this)");
            contact.textContent = "Contact " + request.teamName;
            row.append(" ", contact);
          } else {
            row.textContent = request.teamName + " asked to add you.";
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
      panel.hidden = false;
      panel.dataset.contactKey = key;
      const target = contactTarget(key);
      heading.textContent = "Contact " + target.name;
      note.textContent = "This opens your text or email app. The address is not printed on the card.";
      applyContactLinks(target, message.value);
      panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    function contactTarget(key) {
      if (key.indexOf("request:") === 0) {
        const request = readRequests().find(function (item) { return item.id === key.slice(8); });
        return { name: request.teamName, contact: request.contact };
      }
      const entry = readSaved().find(function (item) { return item.id === key; });
      return { name: entry.firstName, contact: entry.contact };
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
      writeRequests(readRequests().map(function (item) {
        if (item.id === id) item.status = statusName;
        return item;
      }));
      renderSaved();
      setStatus(statusName === "approved" ? "Approved. Use Contact to text or email each other." : "Request declined.");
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
      return hostUnlocked() || readMine().indexOf(id) !== -1;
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

  function hostUnlocked() {
    try {
      return sessionStorage.getItem("snpj138-trivia-host") === "yes";
    } catch (error) {
      return false;
    }
  }

  function readMine() {
    try {
      const parsed = JSON.parse(localStorage.getItem(MINE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function writeMine(ids) {
    try {
      localStorage.setItem(MINE_KEY, JSON.stringify(ids));
      return true;
    } catch (error) {
      return false;
    }
  }

  function rememberMine(id) {
    const mine = readMine();
    if (mine.indexOf(id) === -1) mine.push(id);
    writeMine(mine);
  }

  function forgetMine(id) {
    writeMine(readMine().filter(function (item) { return item !== id; }));
  }

  function claimExistingSignups() {
    if (localStorage.getItem(MINE_KEY) !== null) return;
    writeMine(readSaved().map(function (entry) { return entry.id; }));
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

  function initHost() {
    const gate = document.getElementById("host-gate");
    const tools = document.getElementById("host-tools");
    const review = document.getElementById("host-review");
    if (!gate || !tools) return;
    const form = document.getElementById("host-form");
    const status = document.getElementById("host-status");

    function unlock() {
      gate.hidden = true;
      tools.hidden = false;
      if (review) review.hidden = false;
      document.dispatchEvent(new Event("snpj-host-unlocked"));
    }

    try {
      if (sessionStorage.getItem("snpj138-trivia-host") === "yes") unlock();
    } catch (error) {}

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      const input = document.getElementById("host-code");
      if (input.value.trim().toLowerCase() !== "strabane138") {
        status.hidden = false;
        status.textContent = "That host code did not match.";
        input.focus();
        return;
      }
      try { sessionStorage.setItem("snpj138-trivia-host", "yes"); } catch (error) {}
      unlock();
      const heading = tools.querySelector("h2");
      if (heading) heading.focus();
    });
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
