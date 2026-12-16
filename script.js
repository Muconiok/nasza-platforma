
// =====================================================
// NASZA PLATFORMA - GŁÓWNY SILNIK GIER
// =====================================================

// 1. KONFIGURACJA SUPABASE
// Wklej tutaj Project URL i klucz PUBLICZNY (publishable).
// NIGDY nie wklejaj tutaj klucza secret ani service_role.

const SUPABASE_URL = "https://dtwzcprqfcglnasmidje.supabase.co/rest/v1/";
const SUPABASE_PUBLIC_KEY = "sb_publishable_SGCsdk_BdAF3f9L5jaP_zQ_NYSq2IaX";

let supabaseClient = null;

function initializeSupabase() {
    if (supabaseClient) return true;
    if (
        SUPABASE_URL.startsWith("WKLEJ_") ||
        SUPABASE_PUBLIC_KEY.startsWith("WKLEJ_")
    ) {
        return false;
    }

    if (!window.supabase || !window.supabase.createClient) {
        return false;
    }

    try {
        supabaseClient = window.supabase.createClient(
            SUPABASE_URL,
            SUPABASE_PUBLIC_KEY
        );
        return true;
    } catch (error) {
        console.error("Błąd Supabase:", error);
        return false;
    }
}

// =====================================================
// 2. ZMIENNE GLOBALNE
// =====================================================

const $ = id => document.getElementById(id);

let currentGame = null;

let roomChannel = null;
let currentRoom = null;

const clientId = (
    window.crypto && crypto.randomUUID
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2)
);

const PIECES = {
    w: {
        k: "♔", q: "♕", r: "♖",
        b: "♗", n: "♘", p: "♙"
    },
    b: {
        k: "♚", q: "♛", r: "♜",
        b: "♝", n: "♞", p: "♟"
    }
};

const RED_NUMBERS = new Set([
    1, 3, 5, 7, 9, 12, 14, 16, 18,
    19, 21, 23, 25, 27, 30, 32, 34, 36
]);

let chessGame = null;
let chessPly = 0;
let selectedChessSquare = null;

let tttState = null;

let lastRouletteNumber = null;

let clickerState = {
    points: 0,
    power: 1,
    upgradeCost: 25
};

let memoryState = null;

// =====================================================
// 3. POMOCNICZE FUNKCJE
// =====================================================

function setConnectionStatus(message) {
    const element = $("connectionStatus");
    if (element) element.textContent = message;
}

function getNickname() {
    const field = $("nickname");
    const name = (field?.value || "Gracz")
        .trim()
        .replace(/[<>]/g, "")
        .slice(0, 20);

    return name || "Gracz";
}

function saveNickname() {
    localStorage.setItem("np_nickname", getNickname());
}

function createRoomCode() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);

    return Array.from(
        bytes,
        value => alphabet[value % alphabet.length]
    ).join("");
}

function displayRoomInfo(code) {
    $("roomInfo").classList.remove("hidden");
    $("roomCodeDisplay").textContent = code;
}

function showGame(title) {
    $("gameArea").classList.remove("hidden");
    $("gameTitle").textContent = title;
    $("gameContent").innerHTML = "";

    $("gameArea").scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

function updateRoomStatus() {
    if (!roomChannel || !currentRoom) return;

    const states = roomChannel.presenceState();
    const players = Object.values(states)
        .reduce((sum, entries) => sum + entries.length, 0);

    const otherPlayers = Math.max(0, players - 1);

    setConnectionStatus(
        "Pokój " + currentRoom.code +
        " | Gracze online: " + players +
        " | " + (otherPlayers > 0
            ? "Przeciwnik jest w pokoju."
            : "Czekamy na drugiego gracza.")
    );
}

function safeJSONCopy(value) {
    return JSON.parse(JSON.stringify(value));
}

// =====================================================
// 4. POKOJE MULTIPLAYER
// =====================================================

async function sendRoomEvent(event, payload = {}) {
    if (!roomChannel) return;

    const result = await roomChannel.send({
        type: "broadcast",
        event,
        payload
    });

    if (result !== "ok") {
        setConnectionStatus(
            "Wiadomość nie została potwierdzona. Sprawdź połączenie."
        );
    }
}

async function sendRoomState(channel = roomChannel) {
    if (!channel || !currentRoom) return;

    let state;

    if (currentRoom.game === "chess") {
        state = {
            fen: chessGame.fen(),
            ply: chessPly,
            history: chessGame.history()
        };
    } else if (currentRoom.game === "ttt") {
        state = safeJSONCopy(tttState);
    } else {
        state = {
            number: lastRouletteNumber
        };
    }

    await channel.send({
        type: "broadcast",
        event: "room_state",
        payload: {
            game: currentRoom.game,
            state
        }
    });
}

function applyRoomState(payload) {
    if (!currentRoom || payload.game !== currentRoom.game) return;

    if (currentRoom.game === "chess") {
        try {
            const restored = new Chess();

            if (Array.isArray(payload.state.history)) {
                for (const move of payload.state.history) {
                    if (!restored.move(move)) {
                        throw new Error("Nie udało się odtworzyć partii.");
                    }
                }
            } else {
                restored.load(payload.state.fen);
            }

            chessGame = restored;
            chessPly = payload.state.ply || 0;
            selectedChessSquare = null;
            renderChess();
        } catch (error) {
            console.error(error);
            setConnectionStatus("Nie udało się pobrać stanu szachów.");
        }
    }

    if (currentRoom.game === "ttt") {
        tttState = safeJSONCopy(payload.state);
        renderTicTacToe();
    }

    if (currentRoom.game === "roulette") {
        lastRouletteNumber = payload.state.number;

        if (lastRouletteNumber !== null) {
            showRouletteResult(lastRouletteNumber, false);
        }
    }
}

async function connectToRoom(game, isHost, code) {
    if (!initializeSupabase() && !supabaseClient) {
        setConnectionStatus(
            "Najpierw uzupełnij Project URL i klucz publiczny w script.js."
        );
        return;
    }

    if (!window.Chess) {
        setConnectionStatus("Nie udało się załadować biblioteki szachowej.");
        return;
    }

    if (roomChannel) {
        await leaveRoom(false);
    }

    saveNickname();

    currentRoom = {
        game,
        code,
        role: isHost ? "host" : "guest",
        nickname: getNickname()
    };

    currentGame = game;

    if (game === "chess") {
        chessGame = new Chess();
        chessPly = 0;
        selectedChessSquare = null;
    }

    if (game === "ttt") {
        tttState = createTttState();
    }

    if (game === "roulette") {
        lastRouletteNumber = null;
    }

    const topic = "nasza-platforma-" + game + "-" + code;

    const channel = supabaseClient.channel(topic, {
    config: {
        private: false,
        broadcast: {
            self: false
        },
        presence: {
            key: clientId
        }
    }
});
    roomChannel = channel;

    channel.on("presence", { event: "sync" }, () => {
        if (roomChannel === channel) updateRoomStatus();
    });

    channel.on("broadcast", { event: "hello" }, async ({ payload }) => {
        if (
            roomChannel === channel &&
            currentRoom?.role === "host"
        ) {
            await sendRoomState(channel);
        }
    });

    channel.on("broadcast", { event: "room_state" }, ({ payload }) => {
        if (roomChannel === channel && currentRoom?.role === "guest") {
            applyRoomState(payload);
        }
    });

    channel.on("broadcast", { event: "game_action" }, ({ payload }) => {
        if (roomChannel === channel) {
            handleRemoteAction(payload);
        }
    });

    showGame(
        game === "chess" ? "♟️ Szachy online" :
        game === "ttt" ? "❌ Kółko i krzyżyk online" :
        "🎡 Ruletka online"
    );

    if (game === "chess") renderChess();
    if (game === "ttt") renderTicTacToe();
    if (game === "roulette") renderRoulette();

    setConnectionStatus("Łączenie z pokojem " + code + "...");

    try {
        await new Promise((resolve, reject) => {
            const timeout = setTimeout(
                () => reject(new Error("Przekroczono czas łączenia.")),
                15000
            );

            channel.subscribe(async status => {
                if (status === "SUBSCRIBED") {
                    clearTimeout(timeout);

                    try {
                        await channel.track({
                            nickname: getNickname(),
                            role: isHost ? "host" : "guest",
                            joined_at: new Date().toISOString()
                        });
                    } catch (error) {
                        console.warn("Presence:", error);
                    }

                    resolve();
                }

                if (
                    status === "CHANNEL_ERROR" ||
                    status === "TIMED_OUT" ||
                    status === "CLOSED"
                ) {
                    clearTimeout(timeout);
                    reject(new Error("Nie udało się połączyć z pokojem."));
                }
            });
        });

        displayRoomInfo(code);
        updateRoomStatus();

        if (!isHost) {
            await channel.send({
                type: "broadcast",
                event: "hello",
                payload: {
                    nickname: getNickname(),
                    clientId
                }
            });

            // Ponawiamy prośbę o stan gry, gdy host jeszcze się łączy.
            setTimeout(() => {
                if (roomChannel === channel) {
                    channel.send({
                        type: "broadcast",
                        event: "hello",
                        payload: { clientId }
                    });
                }
            }, 1200);
        }

        setConnectionStatus(
            "Połączono! Kod pokoju: " + code +
            ". Przekaż go drugiemu graczowi."
        );

    } catch (error) {
        console.error(error);
        setConnectionStatus(error.message);
        await leaveRoom(false);
    }
}

function handleRemoteAction(payload) {
    if (!currentRoom || !payload) return;

    if (payload.kind === "chess_move" && currentRoom.game === "chess") {
        if (payload.ply !== chessPly + 1) return;

        try {
            const result = chessGame.move({
                from: payload.from,
                to: payload.to,
                promotion: payload.promotion || "q"
            });

            if (result) {
                chessPly = payload.ply;
                selectedChessSquare = null;
                renderChess();
            }
        } catch (error) {
            console.warn("Odrzucono nieprawidłowy ruch:", error);
        }
    }

    if (payload.kind === "chess_restart" && currentRoom.game === "chess") {
        chessGame = new Chess();
        chessPly = 0;
        selectedChessSquare = null;
        renderChess();
    }

    if (payload.kind === "ttt_move" && currentRoom.game === "ttt") {
        applyTttMove(payload.index, payload.mark, false);
    }

    if (payload.kind === "ttt_reset" && currentRoom.game === "ttt") {
        tttState = safeJSONCopy(payload.state);
        renderTicTacToe();
    }

    if (
        payload.kind === "roulette_result" &&
        currentRoom.game === "roulette"
    ) {
        if (
            Number.isInteger(payload.number) &&
            payload.number >= 0 &&
            payload.number <= 36
        ) {
            showRouletteResult(payload.number, true);
        }
    }
}

async function leaveRoom(showMessage = true) {
    const oldChannel = roomChannel;

    roomChannel = null;
    currentRoom = null;

    $("roomInfo").classList.add("hidden");

    if (oldChannel && supabaseClient) {
        try {
            await supabaseClient.removeChannel(oldChannel);
        } catch (error) {
            console.warn(error);
        }
    }

    if (showMessage) {
        setConnectionStatus("Opuściłeś pokój.");
    }
}

function startRoomCreation() {
    const game = $("onlineGame").value;
    const code = createRoomCode();

    connectToRoom(game, true, code);
}

function joinRoom() {
    const game = $("onlineGame").value;
    const code = $("roomCode").value
        .trim()
        .toUpperCase()
        .replace(/[\s-]/g, "");

    if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
        setConnectionStatus("Kod powinien mieć 8 znaków.");
        return;
    }

    connectToRoom(game, false, code);
}

// =====================================================
// 5. URUCHAMIANIE GIER
// =====================================================

async function openLocalGame(game) {
    if (roomChannel) {
        await leaveRoom(false);
    }

    currentGame = game;

    if (game === "chess") {
        chessGame = new Chess();
        chessPly = 0;
        selectedChessSquare = null;
        showGame("♟️ Szachy");
        renderChess();
    }

    if (game === "ttt") {
        tttState = createTttState();
        showGame("❌ Kółko i krzyżyk");
        renderTicTacToe();
    }

    if (game === "roulette") {
        lastRouletteNumber = null;
        showGame("🎡 Ruletka liczbowa");
        renderRoulette();
    }

    if (game === "clicker") {
        showGame("⚡ Clicker");
        renderClicker();
    }

    if (game === "memory") {
        showGame("🧠 Memory");
        startMemory();
    }
}

// =====================================================
// 6. SZACHY
// =====================================================

function getChessStatus() {
    if (chessGame.in_checkmate()) {
        return "♚ SZACH-MAT! Wygrywają " +
            (chessGame.turn() === "w" ? "czarne" : "białe") + ".";
    }

    if (chessGame.in_stalemate()) {
        return "Remis — pat!";
    }

    if (chessGame.in_draw()) {
        return "Remis — partia zakończona.";
    }

    const turn = chessGame.turn() === "w" ? "białych" : "czarnych";
    let text = "Ruch " + turn + ".";

    if (chessGame.in_check()) {
        text += " SZACH!";
    }

    return text;
}

function chessCanMove() {
    if (!currentRoom) return true;

    const allowedColor =
        currentRoom.role === "host" ? "w" : "b";

    return chessGame.turn() === allowedColor;
}

function renderChess() {
    const board = chessGame.board();

    const files = "abcdefgh";
    const legalTargets = selectedChessSquare
        ? chessGame.moves({
            square: selectedChessSquare,
            verbose: true
        }).map(move => move.to)
        : [];

    let html = `
        <div class="chess-toolbar">
            <strong>${getChessStatus()}</strong>
            <label>
                Promocja:
                <select id="promotionChoice">
                    <option value="q">Hetman</option>
                    <option value="r">Wieża</option>
                    <option value="b">Goniec</option>
                    <option value="n">Skoczek</option>
                </select>
            </label>
        </div>

        <div class="chess-board" id="chessBoard">
    `;

    for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
            const piece = board[row][col];
            const square = files[col] + (8 - row);

            const light = (row + col) % 2 === 0;
            const selected = selectedChessSquare === square;
            const target = legalTargets.includes(square);

            const glyph = piece
                ? PIECES[piece.color][piece.type]
                : "";

            const classes = [
                "chess-square",
                light ? "light" : "dark",
                selected ? "selected" : "",
                target ? "target" : "",
                piece ? "has-piece" : ""
            ].filter(Boolean).join(" ");

            const pieceClass = piece
                ? (piece.color === "w"
                    ? "chess-light-piece"
                    : "chess-dark-piece")
                : "";

            html += `
                <button class="${classes}" data-square="${square}"
                    aria-label="${square}">
                    <span class="${pieceClass}">${glyph}</span>
                </button>
            `;
        }
    }

    html += `
        </div>
        <div class="game-note">
            Wybierz figurę, a następnie pole docelowe.
            ${currentRoom
                ? currentRoom.role === "host"
                    ? "Grasz białymi."
                    : "Grasz czarnymi."
                : "Tryb lokalny — możesz grać obiema stronami."}
        </div>

        <div class="game-actions">
            <button class="secondary-button" id="chessReset"
                ${currentRoom && currentRoom.role !== "host" ? "disabled" : ""}>
                NOWA PARTIA
            </button>
        </div>
    `;

    $("gameContent").innerHTML = html;

    $("chessBoard").querySelectorAll("[data-square]").forEach(button => {
        button.addEventListener("click", () => {
            chessSquareClick(button.dataset.square);
        });
    });

    $("chessReset").addEventListener("click", resetChess);
}

function chessSquareClick(square) {
    if (chessGame.game_over()) return;

    if (!chessCanMove()) {
        setConnectionStatus("Poczekaj na ruch przeciwnika.");
        return;
    }

    const piece = chessGame.get(square);

    if (selectedChessSquare) {
        const possible = chessGame.moves({
            square: selectedChessSquare,
            verbose: true
        });

        if (possible.some(move => move.to === square)) {
            makeChessMove(selectedChessSquare, square);
            return;
        }
    }

    if (piece && piece.color === chessGame.turn()) {
        selectedChessSquare = square;
    } else {
        selectedChessSquare = null;
    }

    renderChess();
}

async function makeChessMove(from, to) {
    const promotion = $("promotionChoice")?.value || "q";

    let move;

    try {
        move = chessGame.move({
            from,
            to,
            promotion
        });
    } catch (error) {
        move = null;
    }

    if (!move) return;

    chessPly++;
    selectedChessSquare = null;

    renderChess();

    if (currentRoom) {
        await sendRoomEvent("game_action", {
            kind: "chess_move",
            from,
            to,
            promotion,
            ply: chessPly
        });
    }
}

async function resetChess() {
    if (currentRoom && currentRoom.role !== "host") {
        setConnectionStatus("Nową partię rozpoczyna gospodarz pokoju.");
        return;
    }

    chessGame = new Chess();
    chessPly = 0;
    selectedChessSquare = null;

    renderChess();

    if (currentRoom) {
        await sendRoomEvent("game_action", {
            kind: "chess_restart"
        });
    }
}

// =====================================================
// 7. KÓŁKO I KRZYŻYK
// =====================================================

function cleanSymbol(value, fallback) {
    const result = (value || "").trim().slice(0, 5);
    return result || fallback;
}

function createTttState() {
    return {
        cells: Array(9).fill(null),
        turn: "X",
        winner: null,
        draw: false,
        symbols: {
            X: cleanSymbol($("symbolX")?.value, "❌"),
            O: cleanSymbol($("symbolO")?.value, "⭕")
        }
    };
}

function getTttWinner(cells) {
    const wins = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8],
        [0, 3, 6], [1, 4, 7], [2, 5, 8],
        [0, 4, 8], [2, 4, 6]
    ];

    for (const combo of wins) {
        const [a, b, c] = combo;

        if (cells[a] && cells[a] === cells[b] && cells[b] === cells[c]) {
            return cells[a];
        }
    }

    return null;
}

function getTttStatus() {
    if (tttState.winner) {
        return "🏆 Wygrywa gracz " + tttState.winner +
            " (" + tttState.symbols[tttState.winner] + ")!";
    }

    if (tttState.draw) {
        return "🤝 Remis!";
    }

    return "Ruch gracza " + tttState.turn +
        " (" + tttState.symbols[tttState.turn] + ")";
}

function renderTicTacToe() {
    if (!tttState) tttState = createTttState();

    let html = `
        <p class="game-message">${getTttStatus()}</p>
        <div class="ttt-board">
    `;

    tttState.cells.forEach((value, index) => {
        html += `
            <button class="ttt-cell" data-index="${index}"
                aria-label="Pole ${index + 1}">
                ${value ? tttState.symbols[value] : ""}
            </button>
        `;
    });

    html += `
        </div>
        <div class="game-note">
            ${currentRoom
                ? currentRoom.role === "host"
                    ? "Jesteś graczem X."
                    : "Jesteś graczem O."
                : "Tryb lokalny — dwóch graczy na jednym urządzeniu."}
        </div>
        <div class="game-actions">
            <button class="secondary-button" id="tttReset"
                ${currentRoom && currentRoom.role !== "host" ? "disabled" : ""}>
                NOWA GRA
            </button>
        </div>
    `;

    $("gameContent").innerHTML = html;

    $("gameContent").querySelectorAll("[data-index]").forEach(button => {
        button.addEventListener("click", () => {
            const index = Number(button.dataset.index);
            const mark = tttState.turn;

            if (currentRoom) {
                const allowedMark =
                    currentRoom.role === "host" ? "X" : "O";

                if (mark !== allowedMark) {
                    setConnectionStatus("Poczekaj na ruch przeciwnika.");
                    return;
                }
            }

            applyTttMove(index, mark, true);
        });
    });

    $("tttReset").addEventListener("click", resetTtt);
}

function applyTttMove(index, mark, broadcast) {
    if (!tttState || tttState.winner || tttState.draw) return;
    if (tttState.cells[index] !== null) return;
    if (tttState.turn !== mark) return;

    tttState.cells[index] = mark;

    const winner = getTttWinner(tttState.cells);

    if (winner) {
        tttState.winner = winner;
    } else if (tttState.cells.every(cell => cell !== null)) {
        tttState.draw = true;
    } else {
        tttState.turn = mark === "X" ? "O" : "X";
    }

    renderTicTacToe();

    if (broadcast && currentRoom) {
        sendRoomEvent("game_action", {
            kind: "ttt_move",
            index,
            mark
        });
    }
}

async function resetTtt() {
    if (currentRoom && currentRoom.role !== "host") {
        setConnectionStatus("Nową grę rozpoczyna gospodarz pokoju.");
        return;
    }

    tttState = createTttState();
    renderTicTacToe();

    if (currentRoom) {
        await sendRoomEvent("game_action", {
            kind: "ttt_reset",
            state: tttState
        });
    }
}

// =====================================================
// 8. RULETKA LICZBOWA
// =====================================================

function getRouletteColor(number) {
    if (number === 0) return "zielony";
    return RED_NUMBERS.has(number) ? "czerwony" : "czarny";
}

function randomRouletteNumber() {
    return Math.floor(Math.random() * 37);
}

function showRouletteResult(number, animate = true) {
    lastRouletteNumber = number;

    const wheel = $("rouletteWheel");
    const result = $("rouletteResult");

    if (!wheel || !result) return;

    if (animate) {
        wheel.style.transform = "rotate(" +
            (1080 + Math.floor(Math.random() * 360)) + "deg)";
    }

    const color = getRouletteColor(number);

    const colorEmoji = color === "zielony"
        ? "🟢"
        : color === "czerwony"
            ? "🔴"
            : "⚫";

    const center = $("rouletteCenter");
    if (center) center.textContent = number;

    result.textContent =
        "Wylosowano: " + number + " " + colorEmoji + " " + color;
}

function renderRoulette() {
    const numberText = lastRouletteNumber === null
        ? "?"
        : lastRouletteNumber;

    $("gameContent").innerHTML = `
        <p>Wspólne losowanie liczb od 0 do 36.</p>
        <p class="game-note">
            0 jest zielone. Pozostałe liczby są czerwone albo czarne.
            To wyłącznie losowanie, bez zakładów i pieniędzy.
        </p>

        <div class="roulette-layout">
            <div class="roulette-wheel" id="rouletteWheel">
                <div class="roulette-center" id="rouletteCenter">
                    ${numberText}
                </div>
            </div>

            <div>
                <div class="roulette-result" id="rouletteResult">
                    ${lastRouletteNumber === null
                        ? "Gotowy do losowania?"
                        : "Ostatni wynik: " + lastRouletteNumber}
                </div>
                <button class="main-button" id="rouletteSpin">
                    🎡 LOSUJ
                </button>
            </div>
        </div>
    `;

    $("rouletteSpin").addEventListener("click", spinRoulette);
}

async function spinRoulette() {
    const button = $("rouletteSpin");
    if (!button || button.disabled) return;

    button.disabled = true;

    const number = randomRouletteNumber();

    showRouletteResult(number, true);

    if (currentRoom) {
        await sendRoomEvent("game_action", {
            kind: "roulette_result",
            number
        });
    }

    setTimeout(() => {
        if ($("rouletteSpin")) {
            $("rouletteSpin").disabled = false;
        }
    }, 1500);
}

// =====================================================
// 9. CLICKER
// =====================================================

function loadClicker() {
    try {
        const saved = JSON.parse(
            localStorage.getItem("np_clicker") || "null"
        );

        if (saved) {
            clickerState = {
                points: Math.max(0, Number(saved.points) || 0),
                power: Math.max(1, Number(saved.power) || 1),
                upgradeCost: Math.max(25, Number(saved.upgradeCost) || 25)
            };
        }
    } catch (error) {
        console.warn("Nie udało się odczytać clickera.", error);
    }
}

function saveClicker() {
    localStorage.setItem("np_clicker", JSON.stringify(clickerState));
}

function renderClicker() {
    loadClicker();

    $("gameContent").innerHTML = `
        <p>Zdobywaj punkty i ulepszaj siłę kliknięcia!</p>

        <div class="clicker-score" id="clickerScore">
            ${clickerState.points} punktów
        </div>

        <p class="game-note">
            Siła kliknięcia: <strong id="clickerPower">
                ${clickerState.power}
            </strong>
        </p>

        <button class="clicker-main" id="clickerButton">
            ⚡ KLIKNIJ!
        </button>

        <div class="game-actions">
            <button class="secondary-button" id="clickerUpgrade">
                ULEPSZ (${clickerState.upgradeCost} punktów)
            </button>
        </div>

        <p class="game-note" id="clickerMessage">
            Ulepszenia zwiększają liczbę punktów za kliknięcie.
        </p>
    `;

    $("clickerButton").addEventListener("click", () => {
        clickerState.points += clickerState.power;
        updateClickerView();
        saveClicker();
    });

    $("clickerUpgrade").addEventListener("click", () => {
        if (clickerState.points < clickerState.upgradeCost) {
            $("clickerMessage").textContent = "Za mało punktów!";
            return;
        }

        clickerState.points -= clickerState.upgradeCost;
        clickerState.power += 1;
        clickerState.upgradeCost =
            Math.ceil(clickerState.upgradeCost * 1.6);

        updateClickerView();
        saveClicker();

        $("clickerMessage").textContent = "Ulepszenie kupione!";
    });
}

function updateClickerView() {
    $("clickerScore").textContent =
        clickerState.points + " punktów";

    $("clickerPower").textContent = clickerState.power;

    $("clickerUpgrade").textContent =
        "ULEPSZ (" + clickerState.upgradeCost + " punktów)";
}

// =====================================================
// 10. MEMORY
// =====================================================

function startMemory() {
    const symbols = [
        "🚀", "🚀",
        "🏎️", "🏎️",
        "🎮", "🎮",
        "⚽", "⚽",
        "⭐", "⭐",
        "🐉", "🐉",
        "🎯", "🎯",
        "🌎", "🌎"
    ];

    const cards = [...symbols];

    for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
    }

    memoryState = {
        cards,
        flipped: [],
        matched: new Set(),
        moves: 0,
        locked: false
    };

    renderMemory();
}

function getMemoryBest() {
    return Number(localStorage.getItem("np_memory_best")) || 0;
}

function renderMemory() {
    const best = getMemoryBest();

    $("gameContent").innerHTML = `
        <p>Znajdź wszystkie 8 par!</p>

        <p class="game-message" id="memoryInfo">
            Ruchy: ${memoryState.moves}
            | Pary: ${memoryState.matched.size / 2}/8
            | Rekord: ${best || "-"}
        </p>

        <div class="memory-board" id="memoryBoard"></div>

        <div class="game-actions">
            <button class="secondary-button" id="memoryRestart">
                NOWA GRA
            </button>
        </div>
    `;

    const board = $("memoryBoard");

    memoryState.cards.forEach((symbol, index) => {
        const button = document.createElement("button");
        button.className = "memory-card";

        const isVisible =
            memoryState.flipped.includes(index) ||
            memoryState.matched.has(index);

        button.textContent = isVisible ? symbol : "?";

        if (memoryState.matched.has(index)) {
            button.classList.add("matched");
        }

        button.addEventListener("click", () => flipMemoryCard(index));
        board.appendChild(button);
    });

    $("memoryRestart").addEventListener("click", startMemory);
}

function flipMemoryCard(index) {
    if (memoryState.locked) return;
    if (memoryState.matched.has(index)) return;
    if (memoryState.flipped.includes(index)) return;

    memoryState.flipped.push(index);

    if (memoryState.flipped.length === 2) {
        memoryState.moves++;

        const [first, second] = memoryState.flipped;

        if (memoryState.cards[first] === memoryState.cards[second]) {
            memoryState.matched.add(first);
            memoryState.matched.add(second);
            memoryState.flipped = [];

            if (memoryState.matched.size === 16) {
                const previous = getMemoryBest();

                if (!previous || memoryState.moves < previous) {
                    localStorage.setItem(
                        "np_memory_best",
                        String(memoryState.moves)
                    );
                }
            }

            renderMemory();
            return;
        }

        memoryState.locked = true;
        renderMemory();

        setTimeout(() => {
            memoryState.flipped = [];
            memoryState.locked = false;
            renderMemory();
        }, 900);

        return;
    }

    renderMemory();
}

// =====================================================
// 11. INICJALIZACJA STRONY
// =====================================================

function initializePlatform() {
    const savedNickname = localStorage.getItem("np_nickname");

    if (savedNickname) {
        $("nickname").value = savedNickname;
    }

    $("nickname").addEventListener("change", saveNickname);

    $("createRoom").addEventListener("click", startRoomCreation);
    $("joinRoom").addEventListener("click", joinRoom);

    $("copyRoomCode").addEventListener("click", async () => {
        if (!currentRoom) return;

        try {
            await navigator.clipboard.writeText(currentRoom.code);
            setConnectionStatus("Kod pokoju skopiowany!");
        } catch (error) {
            setConnectionStatus(
                "Nie udało się skopiować kodu. Zaznacz go i skopiuj ręcznie."
            );
        }
    });

    $("leaveRoom").addEventListener("click", () => leaveRoom(true));

    $("closeGame").addEventListener("click", () => {
        $("gameArea").classList.add("hidden");
        $("gry").scrollIntoView({ behavior: "smooth" });
    });

    document.querySelectorAll("[data-open]").forEach(button => {
        button.addEventListener("click", () => {
            openLocalGame(button.dataset.open);
        });
    });

    $("roomCode").addEventListener("keydown", event => {
        if (event.key === "Enter") joinRoom();
    });

    // Próba połączenia z Supabase.
    if (initializeSupabase()) {
        setConnectionStatus(
            "Supabase skonfigurowany. Możesz tworzyć pokoje online."
        );
    } else {
        setConnectionStatus(
            "Gry lokalne są gotowe. Uzupełnij dane Supabase, aby włączyć multiplayer."
        );
    }
}

document.addEventListener("DOMContentLoaded", initializePlatform);
