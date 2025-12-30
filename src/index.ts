import blessed from "blessed";

type GameState = {
  GameId: string;
  GameNumber?: string;
  Status?: string;
  GameTime?: {
    TimedGameStatus?: string;
    PlayTime?: string;
    Time?: string;
  };
  HomeTeam: {
    ShortTeamName: string;
    LongTeamName: string;
    Color?: string;
  };
  AwayTeam: {
    ShortTeamName: string;
    LongTeamName: string;
    Color?: string;
  };
  CurrentScore?: {
    Home?: string;
    Away?: string;
  };
  Venue?: {
    Code?: string;
    Name?: string;
  };
  EventDateTime?: {
    Day?: string;
    Month?: string;
    Year?: string;
    Weekday?: string;
    StartTime?: {
      TimeValue?: string;
      TimeFormat?: string;
    };
  };
  Spectators?: string;
  PeriodsGrouped?: Array<{
    PeriodGroupCode?: string;
    Score?: {
      Home?: string;
      Away?: string;
    };
  }>;
  Periods?: Array<{
    Period?: string;
    PeriodCode?: string;
    OrdinalPeriod?: string;
    Displays?: {
      _default?: {
        ShortTitle?: string;
      };
    };
    ScoringActions?: Array<{
      Code?: string;
      TimeOfPlay?: string;
      Scorer?: {
        ReportingName?: string;
        FamilyName?: string;
        GivenName?: string;
      };
      Assistant1?: {
        ReportingName?: string;
      };
      Assistant2?: {
        ReportingName?: string;
      };
      Displays?: {
        _default?: {
          Title?: string;
          Description?: string;
        };
      };
    }>;
  }>;
};

type GameSummary = {
  HomeTeam?: { Points?: string; TeamCode?: string };
  GuestTeam?: { Points?: string; TeamCode?: string };
  GameDateTime?: string | null;
  GameDateTimeUTC?: string | null;
  Status?: string;
  GameNumber?: string;
  GameId?: string;
  Venue?: string;
  Group?: string;
};

const EVENT_ID = process.env.EVENT_ID ?? "37";
const REFRESH_MS = 10_000;
const GAME_URL = (gameId: string) =>
  `https://realtime.iihf.com/gamestate/GetLatestState/${gameId}`;
const SCORES_URL = `https://realtime.iihf.com/gamestate/GetLatestScoresState/${EVENT_ID}`;

const screen = blessed.screen({
  smartCSR: true,
  title: "World Juniors TUI",
});

const headerBox = blessed.box({
  top: 0,
  left: 0,
  width: "100%",
  height: 3,
  border: "line",
  tags: true,
  content: "Loading game data...",
});

const scoreBox = blessed.box({
  top: 3,
  left: 0,
  width: "100%",
  height: 5,
  border: "line",
  tags: true,
  content: "",
});

const detailBox = blessed.box({
  top: 8,
  left: 0,
  width: "100%",
  height: 4,
  border: "line",
  tags: true,
  content: "",
});

const scoringBox = blessed.box({
  top: 12,
  left: 0,
  bottom: 3,
  width: "100%",
  border: "line",
  tags: true,
  scrollable: true,
  alwaysScroll: true,
  keys: true,
  mouse: true,
  label: " Scoring ",
  content: "",
});

const listBox = blessed.list({
  top: 0,
  left: 0,
  bottom: 3,
  width: "100%",
  border: "line",
  tags: true,
  keys: true,
  mouse: true,
  label: " Today's Games ",
  style: {
    selected: {
      inverse: true,
    },
  },
  content: "",
});

const footerBox = blessed.box({
  bottom: 0,
  left: 0,
  width: "100%",
  height: 3,
  border: "line",
  tags: true,
  content: "",
});

screen.append(headerBox);
screen.append(scoreBox);
screen.append(detailBox);
screen.append(scoringBox);
screen.append(listBox);
screen.append(footerBox);
scoringBox.focus();

screen.key(["q", "C-c"], () => {
  if (gameRefreshTimer) {
    clearInterval(gameRefreshTimer);
  }
  screen.destroy();
});

let lastState: GameState | null = null;
let lastError: string | null = null;
let listError: string | null = null;
let lastListUpdate: string | null = null;
let currentView: "list" | "game" = "list";
let currentGameId: string | null = process.env.GAME_ID ?? null;
let currentGames: GameSummary[] = [];
let gameRefreshTimer: ReturnType<typeof setInterval> | null = null;
const parseGameDate = (game: GameSummary): Date | null => {
  const raw = game.GameDateTimeUTC ?? game.GameDateTime ?? null;
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatGameLine = (game: GameSummary): string => {
  const date = parseGameDate(game);
  const dayLabel = date
    ? date.toLocaleDateString([], { month: "short", day: "2-digit" })
    : "TBD";
  const time = date
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "TBD";
  const homeCode = game.HomeTeam?.TeamCode ?? "HOME";
  const guestCode = game.GuestTeam?.TeamCode ?? "AWAY";
  const homePoints = game.HomeTeam?.Points ?? "-";
  const guestPoints = game.GuestTeam?.Points ?? "-";
  const status = game.Status ?? "";
  const venue = game.Venue ? ` | ${game.Venue}` : "";

  return `${dayLabel} ${time} ${guestCode} ${guestPoints} - ${homePoints} ${homeCode} ${status}${venue}`;
};

const formatScoringLines = (state: GameState): string[] => {
  const periods = state.Periods ?? [];
  const lines: string[] = [];

  periods.forEach((period) => {
    const scoring = period.ScoringActions ?? [];
    const periodLabel =
      period.OrdinalPeriod ??
      period.Displays?._default?.ShortTitle ??
      period.Period ??
      period.PeriodCode ??
      "";

    scoring.forEach((action) => {
      const title = action.Displays?._default?.Title ?? action.Code ?? "Goal";
      const scorer =
        action.Scorer?.ReportingName ??
        ([action.Scorer?.GivenName, action.Scorer?.FamilyName]
          .filter(Boolean)
          .join(" ") ||
          action.Displays?._default?.Description);
      const assistants = [
        action.Assistant1?.ReportingName,
        action.Assistant2?.ReportingName,
      ]
        .filter(Boolean)
        .join(", ");
      const scorerLine = scorer
        ? assistants
          ? `${title} (${scorer}; A: ${assistants})`
          : `${title} (${scorer})`
        : title;
      const time = action.TimeOfPlay ?? "";
      const prefixParts = [periodLabel, time].filter(Boolean);
      const prefix =
        prefixParts.length > 0 ? `${prefixParts.join(" ")} - ` : "";
      lines.push(`${prefix}${scorerLine}`);
    });
  });

  return lines.length > 0 ? lines : ["No scoring yet."];
};

const formatDateTime = (state: GameState): string => {
  const dt = state.EventDateTime;
  if (!dt) return "";
  const parts = [dt.Weekday, dt.Month, dt.Day, dt.Year].filter(Boolean);
  const time = dt.StartTime?.TimeFormat ? ` ${dt.StartTime.TimeFormat}` : "";
  return `${parts.join(" ")}${time}`.trim();
};

const renderListView = () => {
  headerBox.hide();
  scoreBox.hide();
  detailBox.hide();
  scoringBox.hide();
  listBox.show();
  listBox.setLabel(" All Games ");

  if (currentGames.length === 0) {
    listBox.setItems(["No games available. Press r to refresh."]);
    listBox.select(0);
  } else {
    listBox.setItems(currentGames.map(formatGameLine));
    listBox.select(0);
  }

  const updated = lastListUpdate ? `Last update: ${lastListUpdate}` : "";
  const errorLine = listError ? ` | Last error: ${listError}` : "";
  footerBox.setContent(
    `Enter: select | r: refresh | q: quit${
      updated ? ` | ${updated}` : ""
    }${errorLine}`
  );
  listBox.focus();
  screen.render();
};

const renderGameView = () => {
  listBox.hide();
  headerBox.show();
  scoreBox.show();
  detailBox.show();
  scoringBox.show();

  if (!lastState || !currentGameId) {
    headerBox.setContent("{bold}Game{/bold} | Waiting for data...");
    scoreBox.setContent("Fetching latest state...");
    detailBox.setContent(lastError ? `Last error: ${lastError}` : "");
    scoringBox.setContent("");
    footerBox.setContent("g: games | q: quit");
    screen.render();
    return;
  }

  const homeShort = lastState.HomeTeam?.ShortTeamName ?? "HOME";
  const awayShort = lastState.AwayTeam?.ShortTeamName ?? "AWAY";
  const homeLong = lastState.HomeTeam?.LongTeamName ?? "Home";
  const awayLong = lastState.AwayTeam?.LongTeamName ?? "Away";
  const homeScore = lastState.CurrentScore?.Home ?? "-";
  const awayScore = lastState.CurrentScore?.Away ?? "-";
  const status = lastState.Status ?? "";
  const gameTime = lastState.GameTime?.PlayTime ?? "";
  const timeMax = lastState.GameTime?.Time ?? "";
  const venue = lastState.Venue?.Name ?? "";
  const spectators = lastState.Spectators
    ? ` | Spectators: ${lastState.Spectators}`
    : "";
  const startTime = formatDateTime(lastState);

  headerBox.setContent(
    `{bold}${awayLong} @ ${homeLong}{/bold} | Game ${lastState.GameId} | ${startTime}`
  );

  scoreBox.setContent(
    ` {bold}${awayShort}{/bold} ${awayScore}  -  ${homeScore} {bold}${homeShort}{/bold}\n` +
      ` Status: ${status}  ${
        gameTime && timeMax ? `(${gameTime}/${timeMax})` : ""
      }`
  );

  const groupedTotals = lastState.PeriodsGrouped?.find(
    (period) => period.PeriodGroupCode === "TOT"
  );
  const totalScore = groupedTotals?.Score;
  const totalsLine = totalScore
    ? `Score: ${awayShort} ${totalScore.Away ?? "-"} | ${homeShort} ${
        totalScore.Home ?? "-"
      }`
    : "";

  detailBox.setContent(
    [
      `Venue: ${venue}${spectators}`,
      totalsLine,
      lastError ? `Last error: ${lastError}` : "",
    ]
      .filter(Boolean)
      .join("\n")
  );

  scoringBox.setContent(formatScoringLines(lastState).join("\n"));
  scoringBox.focus();

  const updated = new Date().toLocaleTimeString();
  footerBox.setContent(
    `Last update: ${updated} | Refresh: ${
      REFRESH_MS / 1000
    }s | Scroll: ↑/↓ | g: games | Press q to quit.`
  );

  screen.render();
};

const render = () => {
  if (currentView === "list") {
    renderListView();
  } else {
    renderGameView();
  }
};

const startGameRefresh = () => {
  if (gameRefreshTimer) {
    clearInterval(gameRefreshTimer);
    gameRefreshTimer = null;
  }
  if (!currentGameId) return;
  gameRefreshTimer = setInterval(() => {
    void fetchGameState(currentGameId!);
  }, REFRESH_MS);
};

const fetchGameState = async (gameId: string): Promise<void> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(GAME_URL(gameId), {
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = (await response.json()) as GameState;
    lastState = data;
    lastError = null;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    lastError = message;
  } finally {
    clearTimeout(timeout);
    render();
  }
};

const fetchGameList = async (): Promise<void> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(SCORES_URL, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = (await response.json()) as GameSummary[];
    currentGames = data;
    listError = null;
    lastListUpdate = new Date().toLocaleTimeString();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    listError = message;
  } finally {
    clearTimeout(timeout);
    render();
  }
};

const setView = (view: "list" | "game") => {
  currentView = view;
  if (view === "list") {
    if (gameRefreshTimer) {
      clearInterval(gameRefreshTimer);
      gameRefreshTimer = null;
    }
    render();
    return;
  }
  if (currentGameId) {
    void fetchGameState(currentGameId);
    startGameRefresh();
  }
  render();
};

listBox.on("select", (_, index) => {
  const game = currentGames[index];
  if (!game?.GameId) return;
  lastState = null;
  lastError = null;
  currentGameId = game.GameId;
  setView("game");
});

screen.key(["g"], () => {
  if (currentView === "game") {
    setView("list");
  }
});

screen.key(["r"], () => {
  if (currentView === "list") {
    void fetchGameList();
  }
});

render();
void fetchGameList();
