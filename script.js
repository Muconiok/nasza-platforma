const modal = document.getElementById("gameModal");
const modalTitle = document.getElementById("modalTitle");
const gameArea = document.getElementById("gameArea");
const closeModal = document.getElementById("modalClose");

document.getElementById("year").textContent = new Date().getFullYear();

document.getElementById("gameSearch").addEventListener("input", (event) => {
  const query = event.target.value.toLocaleLowerCase("pl");
  let visible = 0;
  document.querySelectorAll(".game-card").forEach(card => {
    const matches = card.dataset.search.toLocaleLowerCase("pl").includes(query);
    card.hidden = !matches;
    if (matches) visible++;
  });
  document.getElementById("emptyState").hidden = visible !== 0;
});

document.getElementById("menuToggle").addEventListener("click", () => {
  const nav = document.querySelector(".main-nav");
  const isOpen = nav.classList.toggle("open");
  document.getElementById("menuToggle").setAttribute("aria-expanded", String(isOpen));
});
document.querySelectorAll(".nav-link").forEach(link => link.addEventListener("click", () => {
  document.querySelector(".main-nav").classList.remove("open");
  document.getElementById("menuToggle").setAttribute("aria-expanded", "false");
}));

document.querySelectorAll(".play-button").forEach(button => {
  button.addEventListener("click", () => openGame(button.dataset.game));
});
function openGame(type) {
  modal.hidden = false;
  document.body.style.overflow = "hidden";
  if (type === "tic") startTicTacToe();
  if (type === "memory") startMemory();
  if (type === "wheel") startWheel();
}
function hideGame() {
  modal.hidden = true;
  document.body.style.overflow = "";
}
closeModal.addEventListener("click", hideGame);
modal.addEventListener("click", event => { if (event.target === modal) hideGame(); });
document.addEventListener("keydown", event => { if (event.key === "Escape" && !modal.hidden) hideGame(); });

function startTicTacToe() {
  modalTitle.textContent = "Kółko i krzyżyk";
  gameArea.innerHTML = `<p class="game-status" id="ticStatus">Ruch gracza: X</p>
    <div class="board" id="ticBoard">${Array.from({length:9},(_,i)=>`<button class="cell" data-index="${i}" aria-label="Pole ${i+1}"></button>`).join("")}</div>
    <button class="restart" id="ticRestart">Zagraj ponownie</button>`;
  let board = Array(9).fill("");
  let turn = "X", finished = false;
  const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  const status = document.getElementById("ticStatus");
  function reset() { board = Array(9).fill(""); turn = "X"; finished = false; status.textContent = "Ruch gracza: X"; document.querySelectorAll(".cell").forEach(c=>{c.textContent="";c.className="cell";}); }
  document.getElementById("ticBoard").addEventListener("click", e => {
    const cell = e.target.closest(".cell");
    if (!cell || finished || board[Number(cell.dataset.index)]) return;
    const i = Number(cell.dataset.index); board[i] = turn; cell.textContent = turn; cell.classList.add(turn.toLowerCase());
    const winner = wins.find(line => line.every(index => board[index] === turn));
    if (winner) { finished = true; status.textContent = `Wygrywa gracz ${turn}!`; }
    else if (board.every(Boolean)) { finished = true; status.textContent = "Remis!"; }
    else { turn = turn === "X" ? "O" : "X"; status.textContent = `Ruch gracza: ${turn}`; }
  });
  document.getElementById("ticRestart").addEventListener("click", reset);
}

function startMemory() {
  modalTitle.textContent = "Memory";
  const symbols = ["✦","●","◆","★","☾","▲","✿","⬟"];
  const deck = [...symbols,...symbols].sort(() => Math.random() - .5);
  gameArea.innerHTML = `<p class="game-status" id="memoryStatus">Znajdź wszystkie pary. Ruchy: 0</p><div class="memory-board" id="memoryBoard"></div><button class="restart" id="memoryRestart">Nowa gra</button>`;
  const boardEl = document.getElementById("memoryBoard");
  let first = null, lock = false, moves = 0, matched = 0;
  deck.forEach((symbol,index) => {
    const card = document.createElement("button");
    card.className = "memory-card"; card.textContent = symbol; card.dataset.symbol = symbol; card.dataset.index = index;
    card.setAttribute("aria-label","Zakryta karta");
    boardEl.appendChild(card);
  });
  boardEl.addEventListener("click", e => {
    const card = e.target.closest(".memory-card");
    if (!card || lock || card.classList.contains("revealed") || card.classList.contains("matched")) return;
    card.classList.add("revealed"); card.setAttribute("aria-label",`Karta ${card.dataset.symbol}`);
    if (!first) { first = card; return; }
    moves++; document.getElementById("memoryStatus").textContent = `Znajdź wszystkie pary. Ruchy: ${moves}`;
    if (first.dataset.symbol === card.dataset.symbol) {
      first.classList.add("matched"); card.classList.add("matched"); matched += 2; first = null;
      if (matched === deck.length) document.getElementById("memoryStatus").textContent = `Brawo! Udało się w ${moves} ruchach.`;
    } else {
      lock = true; const previous = first; first = null;
      setTimeout(() => { previous.classList.remove("revealed"); card.classList.remove("revealed"); previous.setAttribute("aria-label","Zakryta karta"); card.setAttribute("aria-label","Zakryta karta"); lock = false; }, 750);
    }
  });
  document.getElementById("memoryRestart").addEventListener("click", startMemory);
}

function startWheel() {
  modalTitle.textContent = "Koło wyzwań";
  const tasks = ["Powiedz coś miłego komuś z grupy","Wymyśl nazwę dla nowej gry","Zrób śmieszną minę","Wymień 3 ulubione gry","Opowiedz krótki dowcip","Wymyśl własne wyzwanie"];
  gameArea.innerHTML = `<div class="wheel-game"><div class="wheel-visual" id="taskWheel"><span>★</span><span>✦</span><span>●</span><span>◆</span></div><div class="task-result" id="taskResult">Gotowi na losowanie?</div><button class="restart" id="spinTask">Losuj wyzwanie</button></div>`;
  document.getElementById("spinTask").addEventListener("click", () => {
    const button = document.getElementById("spinTask");
    button.disabled = true; button.textContent = "Losowanie...";
    const wheel = document.getElementById("taskWheel");
    wheel.animate([{transform:"rotate(0deg)"},{transform:"rotate(1080deg)"}],{duration:1300,easing:"cubic-bezier(.12,.7,.15,1)"});
    setTimeout(() => {
      document.getElementById("taskResult").textContent = tasks[Math.floor(Math.random()*tasks.length)];
      button.disabled = false; button.textContent = "Losuj ponownie";
    },1300);
  });
}
