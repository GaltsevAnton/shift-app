import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { api } from "../../shared/api/api";
import ManagerLayout from "../../app/layouts/ManagerLayout";
import styles from "./AttendancePage.module.css";

const WD_JA     = ["日","月","火","水","木","金","土"];
const MONTHS_JA = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];

const VIEW_MODES = [
  { value: "month",  label: "月" },
  { value: "week",   label: "週" },
  { value: "period", label: "期間" },
];

// リスト専用: 日単位の検索に対応するため「日」を追加（カレンダー側のVIEW_MODESは変更しない）
const LIST_VIEW_MODES = [
  { value: "month",  label: "月" },
  { value: "week",   label: "週" },
  { value: "day",    label: "日" },
  { value: "period", label: "期間" },
];

const SORT_FIELDS = [
  { value: "sortOrder",  label: "順番№" },
  { value: "name",       label: "氏名" },
  { value: "position",   label: "職種・役職" },
  { value: "department", label: "部署" },
];

const SORTABLE_LIST_KEYS = new Set([
  "scheduledInDate", "actualInDate", "inOvertimeTime",
  "scheduledOutDate", "actualOutDate", "outOvertimeTime", "overtimeTime", "fixedOvertime",
]);

const STATUS_FILTER_ITEMS = [
  { value: "working",  label: "出勤中" },
  { value: "break",    label: "休憩中" },
  { value: "finished", label: "退勤済み" },
  { value: "none",     label: "未出勤" },
];

// Строки календаря 勤怠管理 (порядок = порядок на экране и в Excel)
// 表示列 (порядок = порядок в Excel)
const COL_ITEMS = [
  { value: "number",     label: "№" },
  { value: "position",   label: "職種・役職" },
  { value: "department", label: "部署" },
  { value: "off",        label: "公休" },   // столбец справа: дни без смены в シフト管理 (как 公休日数 там)
];
const ROW_ITEMS = [
  { value: "in",    label: "出勤" },
  { value: "out",   label: "退勤" },
  { value: "gross", label: "拘束" },
  { value: "break", label: "休憩" },
  { value: "work",  label: "実働" },
  { value: "overtime", label: "残業" },   // строка на день: 実働 − 所定労働時間（設定）
  { value: "note",  label: "状況" },
];
const ROW_LABEL        = Object.fromEntries(ROW_ITEMS.map(i => [i.value, i.label]));
const SESSION_ROW_KEYS = ["in", "out", "gross", "break", "work"];


// Цвет фона 休憩 по длительности (при 色分け表示). Другие значения — красным, 0分 — без цвета
const BREAK_COLORS = [
  { minutes: 30,  bg: "#fce7f3", label: "30分" },        // светло-розовый
  { minutes: 60,  bg: "#efe3d3", label: "1時間" },       // светло-коричневый
  { minutes: 80,  bg: "#dff3d6", label: "1時間20分" },   // светло-зелёный
  { minutes: 320, bg: "#ece6fb", label: "5時間20分" },   // светло-фиолетовый
];
const BREAK_COLOR_OTHER = "#fecdd3";                    // прочее — красный
function breakColor(mins) {
  if (!mins) return null;
  return BREAK_COLORS.find(b => b.minutes === mins)?.bg || BREAK_COLOR_OTHER;
}

const COLOR_FILTER_ITEMS = [
  { value: "green",   label: "時間通り",           swatch: "#ddeffc" },
  { value: "red",     label: "遅刻（出勤）",       swatch: "#fee2e2" },
  { value: "yellow",  label: "早退（退勤）",       swatch: "#fef9c3" },
  { value: "blue",    label: "シフト予定あり",     swatch: "#ddeffc" },
  { value: "gray",    label: "シフトなし・出勤あり", swatch: "#ffffff" },
];

/* ─── helpers ───────────────────────────────────────────── */
function currentYM() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,"0")}`;
}
function daysInMonth(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}
function dateStr(ym, day) {
  return `${ym}-${String(day).padStart(2,"0")}`;
}
function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function currentMondayLocal() {
  const now = new Date();
  const diff = (now.getDay() + 6) % 7;
  now.setDate(now.getDate() - diff);
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
}
function weeksInMonth(ymStr) {
  const [y, m] = ymStr.split("-").map(Number);
  const first  = new Date(y, m - 1, 1);
  const last   = new Date(y, m, 0);
  const start  = new Date(first);
  start.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  const end    = new Date(last);
  end.setDate(last.getDate() - ((last.getDay() + 6) % 7));
  const weeks  = [];
  let cur = new Date(start);
  while (cur <= end) {
    const ws = `${cur.getFullYear()}-${String(cur.getMonth()+1).padStart(2,"0")}-${String(cur.getDate()).padStart(2,"0")}`;
    const we = new Date(cur); we.setDate(we.getDate() + 6);
    const weStr = `${we.getFullYear()}-${String(we.getMonth()+1).padStart(2,"0")}-${String(we.getDate()).padStart(2,"0")}`;
    weeks.push({ weekStart: ws, weekEnd: weStr });
    cur.setDate(cur.getDate() + 7);
  }
  return weeks;
}
function periodDays(from, to) {
  if (!from || !to) return 0;
  return Math.round((new Date(to) - new Date(from)) / 86400000) + 1;
}
function isNextDayJst(recordedAt, cellDate) {
  if (!recordedAt) return false;
  const d = new Date(recordedAt).toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  return d !== cellDate;
}

// Группируем плоские пробивки в сессии (CLOCK_IN → BREAK_* → CLOCK_OUT) по пользователю и дню
function buildSessionsFromRecords(records) {
  const byUser = {};
  records.forEach(r => {
    if (!byUser[r.userId]) byUser[r.userId] = [];
    byUser[r.userId].push(r);
  });
  const result = {};
  Object.entries(byUser).forEach(([uid, recs]) => {
    const sorted = [...recs].sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
    let cur = null;
    const sessions = [];
    for (const r of sorted) {
      if (r.recordType === "CLOCK_IN") {
        if (cur) sessions.push(cur);
        cur = { workDate: r.workDate, clockIn: r.recordedAt, clockOut: null, breakStart: null, breakEnd: null };
      } else if (cur) {
        if (r.recordType === "BREAK_START") cur.breakStart = r.recordedAt;
        if (r.recordType === "BREAK_END")   cur.breakEnd   = r.recordedAt;
        if (r.recordType === "CLOCK_OUT") { cur.clockOut = r.recordedAt; cur.autoBreakMinutes = r.autoBreakMinutes ?? null; sessions.push(cur); cur = null; }
      }
    }
    if (cur) sessions.push(cur);
    result[uid] = {};
    sessions.forEach(s => {
      if (!result[uid][s.workDate]) result[uid][s.workDate] = [];
      result[uid][s.workDate].push(s);
    });
  });
  return result;
}

const HALF_HOUR_MS = 30 * 60 * 1000;

// 出勤/休憩開始: строго вверх к получасу (даже если ровно на отметке — сдвигаем на следующую)
function roundUpHalfHour(dateLike) {
  const ms = new Date(dateLike).getTime();
  const bucket = Math.floor(ms / HALF_HOUR_MS) + 1;
  return new Date(bucket * HALF_HOUR_MS);
}

// 退勤/休憩終了: строго вниз к получасу (даже если ровно на отметке — сдвигаем на предыдущую)
function roundDownHalfHour(dateLike) {
  const ms = new Date(dateLike).getTime();
  const bucket = Math.floor((ms - 1) / HALF_HOUR_MS);
  return new Date(bucket * HALF_HOUR_MS);
}

// Округление ДЛИТЕЛЬНОСТИ (не меток) к ближайшим 30 мин — используется для перерыва
function roundNearestHalfHourMinutes(mins) {
  return Math.round(mins / 30) * 30;
}

function toMinutesOfDay(hhmm) {
  if (!hhmm) return null;
  const [h, m] = hhmm.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

// Плановое время (HH:MM) + дата (YYYY-MM-DD) → реальный Date в JST
function planTimeToDate(workDate, hhmm) {
  if (!workDate || !hhmm) return null;
  const t = hhmm.slice(0, 5);
  return new Date(`${workDate}T${t}:00+09:00`);
}

// Плановая длительность перерыва слота: ручной override, иначе авто по 休憩ルール от ПЛАНОВОЙ длительности
function plannedSlotBreakMinutes(slot, breakRules = []) {
  if (!slot) return 0;
  if (slot.breakOverrideMinutes !== null && slot.breakOverrideMinutes !== undefined) {
    return slot.breakOverrideMinutes;
  }
  const start = toMinutesOfDay(slot.startTime);
  let end = toMinutesOfDay(slot.endTime);
  if (start === null || end === null) return 0;
  if (end <= start) end += 24 * 60; // смена через полночь
  const duration = end - start;
  const rule = [...breakRules]
    .filter(r => duration > r.thresholdMinutes)
    .sort((a, b) => b.thresholdMinutes - a.thresholdMinutes)[0];
  return rule ? rule.breakMinutes : 0;
}

// Авторасчёт перерыва по ФАКТИЧЕСКОЙ длительности (старая логика, для дней без плана)
function autoBreakMinutesByGross(grossMin, breakRules = []) {
  const rule = [...breakRules]
    .filter(r => grossMin > r.thresholdMinutes)
    .sort((a, b) => b.thresholdMinutes - a.thresholdMinutes)[0];
  return rule ? rule.breakMinutes : 0;
}

// Сопоставление фактических смен с плановыми слотами: по порядку (сортировка по времени начала)
function matchSessionsToSlots(sessions, slots) {
  const sortedSessions = [...sessions].sort((a, b) => new Date(a.clockIn) - new Date(b.clockIn));
  const sortedSlots = [...(slots || [])]
    .filter(sl => sl.startTime)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  return sortedSessions.map((session, i) => ({ session, slot: sortedSlots[i] || null }));
}

// Основной расчёт официального 出勤/退勤/休憩/実働 для одной смены
function computeSessionOfficial(session, slot, workDate, breakRules = []) {
  const hasPlan = !!slot;
  const clockInDate  = session.clockIn  ? new Date(session.clockIn)  : null;
  const clockOutDate = session.clockOut ? new Date(session.clockOut) : null;

  let officialIn = clockInDate, lateIn = false;
  let officialOut = clockOutDate, earlyOut = false;
  let planStart = null, planEnd = null;

  if (hasPlan) {
    planStart = planTimeToDate(workDate, slot.startTime);
    planEnd   = planTimeToDate(workDate, slot.endTime);
    if (planStart && planEnd && (slot.nextDay || planEnd <= planStart)) {
      planEnd = new Date(planEnd.getTime() + 24 * 60 * 60 * 1000);
    }
  }

  if (clockInDate) {
    if (hasPlan && planStart) {
      if (clockInDate < planStart) {
        officialIn = planStart; // строго раньше плана — вовремя
      } else {
        officialIn = roundUpHalfHour(clockInDate); // >= план — опоздание
        lateIn = true;
      }
    } else {
      officialIn = roundUpHalfHour(clockInDate); // нет плана — просто округляем
    }
  }

  if (clockOutDate) {
    if (hasPlan && planEnd) {
      if (clockOutDate > planEnd) {
        officialOut = planEnd; // строго позже плана — вовремя
      } else {
        officialOut = roundDownHalfHour(clockOutDate); // <= план — ушёл рано
        earlyOut = true;
      }
    } else {
      officialOut = roundDownHalfHour(clockOutDate);
    }
  }

  // 休憩
  let officialBreakMinutes = 0;
  if (hasPlan) {
    const planBreakMin = plannedSlotBreakMinutes(slot, breakRules);
    if (session.breakStart && session.breakEnd) {
      const rawMin = Math.round((new Date(session.breakEnd) - new Date(session.breakStart)) / 60000);
      const roundedMin = roundNearestHalfHourMinutes(Math.max(rawMin, 0));
      officialBreakMinutes = roundedMin <= planBreakMin ? planBreakMin : roundedMin;
    } else {
      officialBreakMinutes = planBreakMin; // не пробивал — берём план как есть
    }
  } else {
    if (session.breakStart && session.breakEnd) {
      const rawMin = Math.round((new Date(session.breakEnd) - new Date(session.breakStart)) / 60000);
      officialBreakMinutes = rawMin > 0 ? rawMin : 0; // старая логика: точный факт, без округления
    } else if (session.autoBreakMinutes !== null && session.autoBreakMinutes !== undefined) {
      officialBreakMinutes = session.autoBreakMinutes; // день без смены — перерыв, сохранённый при 退勤
    } else if (officialIn && officialOut) {
      const grossMin = Math.round((officialOut - officialIn) / 60000);
      officialBreakMinutes = autoBreakMinutesByGross(grossMin, breakRules);
    }
  }

  let workMin = null;
  if (officialIn && officialOut) {
    const grossMin = Math.round((officialOut - officialIn) / 60000);
    workMin = Math.max(grossMin - officialBreakMinutes, 0);
  }

  // как в Excel: вовремя — светло-голубой, 遅刻 — красный, 早退 — жёлтый, без смены — без заливки
  const inColor  = !clockInDate  ? null : (!hasPlan ? null : (lateIn   ? "#fee2e2" : "#ddeffc"));
  const outColor = !clockOutDate ? null : (!hasPlan ? null : (earlyOut ? "#fef9c3" : "#ddeffc"));

  return { officialIn, officialOut, officialBreakMinutes, workMin, hasPlan, lateIn, earlyOut, inColor, outColor };
}

function fmtHM(mins) {
  if (mins === null || mins === undefined) return "0時間0分";
  const h = Math.floor(mins / 60), m = mins % 60;
  return `${h}時間${m}分`;
}

function fmtTime(instant) {
  if (!instant) return "--:--";
  return new Date(instant).toLocaleTimeString("ja-JP", {
    hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo",
  });
}
function saveFilterSet(key, set) {
  try { localStorage.setItem(key, JSON.stringify([...set])); } catch { /* ignore */ }
}
function loadFilterSet(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? new Set(JSON.parse(raw)) : null;
  } catch { return null; }
}
function getName() {
  return localStorage.getItem("staffName") || "";
}
function pagerBtnStyle(disabled) {
  return {
    padding: "5px 10px", fontSize: 13, border: "1px solid #ccc", borderRadius: 6,
    background: disabled ? "#f1f5f9" : "#fff",
    color: disabled ? "#cbd5e1" : "#334155",
    cursor: disabled ? "not-allowed" : "pointer",
  };
}

/* ─── small UI helpers (новый дизайн 2026-10-02) ────────── */
const cx = (...a) => a.filter(Boolean).join(" ");

function Chevron({ open }) {
  return (
    <svg className={cx(styles.chev, open && styles.chevOpen)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const TB_ICON = {
  viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
};
function IcoCalendar() { return (<svg {...TB_ICON}><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 9.5h17M8 3v4M16 3v4" /></svg>); }
function IcoList()     { return (<svg {...TB_ICON}><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></svg>); }
function IcoDownload() { return (<svg {...TB_ICON}><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5" /><path d="M4.5 19.5h15" /></svg>); }
function IcoBell()     { return (<svg {...TB_ICON}><path d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 1.5h-15z" /><path d="M10 20.5a2 2 0 004 0" /></svg>); }
function IcoGear()     { return (<svg {...TB_ICON}><circle cx="12" cy="12" r="3" /><path d="M12 2.8v2.4M12 18.8v2.4M4.2 7.5l2.1 1.2M17.7 15.3l2.1 1.2M4.2 16.5l2.1-1.2M17.7 8.7l2.1-1.2" /><circle cx="12" cy="12" r="7" /></svg>); }
function IcoUser()     { return (<svg {...TB_ICON}><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20c0-4 3.4-6.5 7.5-6.5s7.5 2.5 7.5 6.5" /></svg>); }
function IcoLogout()   { return (<svg {...TB_ICON}><path d="M14 4H7a2 2 0 00-2 2v12a2 2 0 002 2h7" /><path d="M11 12h9M17 8.5l3.5 3.5-3.5 3.5" /></svg>); }
function IcoSearch()   { return (<svg {...TB_ICON}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></svg>); }
function IcoPrev()     { return (<svg {...TB_ICON}><path d="M15 6l-6 6 6 6" /></svg>); }
function IcoNext()     { return (<svg {...TB_ICON}><path d="M9 6l6 6-6 6" /></svg>); }
function IcoClear()    { return (<svg {...TB_ICON} strokeWidth={2.4}><path d="M7 7l10 10M17 7L7 17" /></svg>); }
function IcoEdit()     { return (<svg {...TB_ICON}><path d="M4 20h4l10.5-10.5a2.1 2.1 0 00-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>); }
function IcoTrash()    { return (<svg {...TB_ICON}><path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12.5a1 1 0 001 .9h7a1 1 0 001-.9l1-12.5M9.5 7V4.5h5V7" /></svg>); }
function IcoClock()    { return (<svg {...TB_ICON}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>); }

// Плашка типа 打刻 — цвета как на киоске
const TYPE_CLASS = { CLOCK_IN: "dpTypeIn", CLOCK_OUT: "dpTypeOut", BREAK_START: "dpTypeBreak", BREAK_END: "dpTypeBack" };
const JP_WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
// "2026-09-23" → "2026年9月23日（水）"
function fmtJpDate(dateStr) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  const wd = JP_WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return `${y}年${m}月${d}日（${wd}）`;
}

// Закрытие выпадающего списка по клику мимо
function useOutsideClose(open, setOpen, ref) {
  useEffect(() => {
    if (!open) return;
    function onDown(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Универсальная кнопка + панель (для 状態 / 並び替え / 表示行 / その他)
function DropdownShell({ label, filtered, align, width, className, children }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useOutsideClose(open, setOpen, ref);
  return (
    <div ref={ref} className={cx(styles.wpDropdownWrap, className)}>
      <button type="button"
        className={cx(styles.wpDropdownBtn, open && styles.wpDropdownBtnActive, filtered && styles.wpDropdownBtnFiltered)}
        onClick={() => setOpen(v => !v)}>
        {label}
        <Chevron open={open} />
      </button>
      {open && (
        <div className={cx(styles.wpDropdownPanel, align === "right" && styles.panelRight)}
          style={width ? { width } : undefined}>
          {children}
        </div>
      )}
    </div>
  );
}

// Группа чекбоксов внутри панели (заголовок + すべて + пункты)
function CheckGroup({ title, items, set, onToggle, onToggleAll, hideAll }) {
  const keys  = items.map(i => i.value);
  const allOn = keys.length > 0 && keys.every(k => set.has(k));
  const someOn = keys.some(k => set.has(k));
  return (
    <div className={styles.panelGroup}>
      {title && <div className={styles.panelTitle}>{title}</div>}
      {!hideAll && (
        <label className={styles.wpDropdownAll}>
          <input type="checkbox" className={styles.colToggleCheck}
            checked={allOn}
            ref={el => { if (el) el.indeterminate = !allOn && someOn; }}
            onChange={() => onToggleAll(keys, !allOn)}
          />
          <span>すべて</span>
        </label>
      )}
      {items.map(item => (
        <label key={item.value} className={styles.wpDropdownItem}>
          <input type="checkbox" className={styles.colToggleCheck}
            checked={set.has(item.value)}
            onChange={() => onToggle(item.value)}
          />
          {item.swatch && <span className={styles.swatch} style={{ background: item.swatch }} />}
          <span>{item.label}</span>
        </label>
      ))}
    </div>
  );
}

// Список полей сортировки (клик по активному — смена направления)
function SortList({ sortConfig, setSortConfig }) {
  return (
    <div className={styles.panelGroup}>
      <div className={styles.panelTitle}>並び替え</div>
      {SORT_FIELDS.map(f => {
        const active = sortConfig.field === f.value;
        return (
          <button key={f.value} type="button"
            className={cx(styles.sortItem, active && styles.sortItemActive)}
            onClick={() => setSortConfig({
              field: f.value,
              dir: active ? (sortConfig.dir === "asc" ? "desc" : "asc") : "asc",
            })}>
            <span>{f.label}</span>
            <span className={styles.sortDir}>{active ? (sortConfig.dir === "asc" ? "↑" : "↓") : ""}</span>
          </button>
        );
      })}
    </div>
  );
}
/* ─── CheckDropdown ─────────────────────────────────────── */
function CheckDropdown({ label, items, visibleSet, onToggle, onToggleAll, extraItems, panelMaxHeight, panelWidth, panelHeight, searchable, hideAll }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef();

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      function onDown(e) {
        if (ref.current && !ref.current.contains(e.target)) setOpen(false);
      }
      document.addEventListener("mousedown", onDown);
      return () => document.removeEventListener("mousedown", onDown);
    }, 50);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => { if (!open) setSearch(""); }, [open]);

  const allKeys = [...items.map(i => i.value), ...(extraItems||[]).map(i => i.value)];
  const allOn   = allKeys.length > 0 && allKeys.every(k => visibleSet.has(k));
  const someOn  = allKeys.some(k => visibleSet.has(k));
  const isFiltered = !allOn;

  const q = search.trim().toLowerCase();
  const displayItems = q ? items.filter(i => (i.label || "").toLowerCase().includes(q)) : items;

  const panelStyle = {
    ...(panelWidth ? { width: panelWidth } : {}),
    ...(panelHeight
      ? { height: panelHeight, overflowY: "auto" }
      : (panelMaxHeight ? { maxHeight: panelMaxHeight, overflowY: "auto" } : {})),
  };

  return (
    <div ref={ref} className={styles.wpDropdownWrap}>
      <button type="button"
        className={`${styles.wpDropdownBtn} ${open ? styles.wpDropdownBtnActive : ""} ${isFiltered ? styles.wpDropdownBtnFiltered : ""}`}
        onClick={() => setOpen(v => !v)}>
        {label}
        <Chevron open={open} />
      </button>
      {open && (
        <div className={styles.wpDropdownPanel} style={panelStyle}>
          {searchable && (
            <div style={{ padding: "6px 8px" }}>
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="氏名で検索..."
                autoFocus
                style={{
                  width: "100%", padding: "5px 8px", fontSize: 13,
                  border: "1px solid #e2e8f0", borderRadius: 6,
                  outline: "none", boxSizing: "border-box",
                }}
              />
            </div>
          )}
          {!hideAll && (
            <>
              <label className={styles.wpDropdownAll}>
                <input type="checkbox" className={styles.colToggleCheck}
                  checked={allOn}
                  ref={el => { if (el) el.indeterminate = !allOn && someOn; }}
                  onChange={() => onToggleAll(allKeys, !allOn)}
                />
                <span>すべて</span>
              </label>
              <div className={styles.wpDropdownDivider} />
            </>
          )}
          {displayItems.map(item => (
            <label key={item.value} className={styles.wpDropdownItem}>
              <input type="checkbox" className={styles.colToggleCheck}
                checked={visibleSet.has(item.value)}
                onChange={() => onToggle(item.value)}
              />
              <span>{item.label}</span>
            </label>
          ))}
          {displayItems.length === 0 && (
            <div style={{ padding: "10px 12px", fontSize: 12, color: "#94a3b8" }}>
              該当するスタッフがいません
            </div>
          )}
          {extraItems && extraItems.length > 0 && (
            <>
              <div className={styles.wpDropdownDivider} />
              {extraItems.map(item => (
                <label key={item.value} className={styles.wpDropdownItem}>
                  <input type="checkbox" className={styles.colToggleCheck}
                    checked={visibleSet.has(item.value)}
                    onChange={() => onToggle(item.value)}
                  />
                  <span className={styles.wpSpecialLabel}>{item.label}</span>
                </label>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ─── AttendancePage ────────────────────────────────────── */
export default function AttendancePage({ view, onNavigate, onLogout }) {

  /* ── view mode ── */
  const [viewMode, setViewMode] = useState(
    () => localStorage.getItem("attViewMode") || "month"
  );
  const [ym, setYm] = useState(
    () => localStorage.getItem("attSelectedMonth") || currentYM()
  );
  const [selectedWeek, setSelectedWeek] = useState(
    () => localStorage.getItem("attSelectedWeek") || currentMondayLocal()
  );
  const [periodFrom, setPeriodFrom] = useState(
    () => localStorage.getItem("attRangeFrom") || ""
  );
  const [periodTo, setPeriodTo] = useState(
    () => localStorage.getItem("attRangeTo") || ""
  );

  /* ── data ── */
  const [records,     setRecords]     = useState([]);
  const [staff,       setStaff]       = useState([]);
  const [positions,   setPositions]   = useState({});
  const [staffDepts,  setStaffDepts]  = useState({});
  const [departments, setDepartments] = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [err,         setErr]         = useState(null);

  /* ── filters ── */
  const [visiblePositions,   setVisiblePositions]   = useState(() => loadFilterSet("attFilterPos")    || new Set());
  const [visibleDepartments, setVisibleDepartments] = useState(() => loadFilterSet("attFilterDept")   || new Set());
  const [visibleStatuses,    setVisibleStatuses]    = useState(() => loadFilterSet("attFilterStatus") || new Set(STATUS_FILTER_ITEMS.map(i => i.value)));
  const [visibleColors, setVisibleColors] = useState(() => loadFilterSet("attFilterColor") || new Set(COLOR_FILTER_ITEMS.map(i => i.value)));
  const [sortConfig, setSortConfig] = useState({ field: "sortOrder", dir: "asc" });
  const [showInactive, setShowInactive] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [shiftMap, setShiftMap] = useState({});
  const [breakRules, setBreakRules] = useState([]);
  const [visibleRows, setVisibleRows] = useState(() => {
    const saved = loadFilterSet("attRowVisibility");
    if (!saved) return new Set(ROW_ITEMS.map(i => i.value));
    // строка 残業 добавлена 2026-10-28 — у тех, кто уже сохранял 表示行, включаем её один раз
    try {
      if (!localStorage.getItem("attRowOvertimeAdded")) {
        saved.add("overtime");
        localStorage.setItem("attRowOvertimeAdded", "1");
      }
    } catch { /* ignore */ }
    return saved;
  });
  // 所定労働時間（1日, мин）из 設定 → 残業 = 実働 − это значение. null — ещё не загружено / ошибка
  const [otThreshold, setOtThreshold] = useState(null);
  useEffect(() => {
    api.settingsWorkGet()
      .then(r => setOtThreshold(Number.isFinite(r?.overtimeThresholdMinutes) ? r.overtimeThresholdMinutes : null))
      .catch(() => setOtThreshold(null));
  }, []);
  const [showColors, setShowColors] = useState(() => localStorage.getItem("attShowColors") !== "0");
  // 表示列: №・職種・役職・部署 — влияет и на экран, и на Excel
  const [colVisibility, setColVisibility] = useState(() => {
    try {
      const raw = localStorage.getItem("attColVisibility");
      return raw ? { number: true, position: true, department: true, off: true, ...JSON.parse(raw) }
                 : { number: true, position: true, department: true, off: true };
    } catch { return { number: true, position: true, department: true, off: true }; }
  });
  useEffect(() => {
    try { localStorage.setItem("attColVisibility", JSON.stringify(colVisibility)); } catch { /* ignore */ }
  }, [colVisibility]);
  const [attStatuses, setAttStatuses] = useState([]); // 勤務状況リスト
  const [notesMap, setNotesMap]       = useState({});  // "userId_date" → {statusId, label}

  /* ── popup ── */
  const [detailPopup, setDetailPopup] = useState(null);
  const [editRecord,  setEditRecord]  = useState(null);
  const [editLoading, setEditLoading] = useState(false);
  const [editErr,     setEditErr]     = useState(null);
  const [deletingId,  setDeletingId]  = useState(null);
  const [deleteErr,   setDeleteErr]   = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null); // запись 打刻, ожидающая подтверждения удаления
  const [photoPopup, setPhotoPopup] = useState(null);
  const [reportLoading, setReportLoading]   = useState(false);
  const [alertMsg, setAlertMsg]             = useState(null);
  const [pageMode, setPageMode]     = useState(() => localStorage.getItem("attPageMode") || "calendar");
  const [listMode, setListMode]     = useState(() => localStorage.getItem("attListMode") || "month");
  const [listDay, setListDay]       = useState(() => localStorage.getItem("attListDay") || new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }));
  const [listYm, setListYm]         = useState(() => localStorage.getItem("attListYm") || currentYM());
  const [listWeek, setListWeek]     = useState(() => localStorage.getItem("attListWeek") || currentMondayLocal());
  const [listPeriodFrom, setListPeriodFrom] = useState(() => localStorage.getItem("attListPeriodFrom") || "");
  const [listPeriodTo, setListPeriodTo]     = useState(() => localStorage.getItem("attListPeriodTo") || "");
  const [listSelectedStaff, setListSelectedStaff] = useState(() => loadFilterSet("attListFilterStaff") || new Set());
  const [listRecords, setListRecords] = useState([]);
  const [listLoading, setListLoading] = useState(false);
  const [listErr, setListErr]         = useState(null);
  const [listSearched, setListSearched] = useState(false);
  const [listSortConfig, setListSortConfig] = useState({ field: "actualInDate", dir: "desc" });
  const [listPageSize, setListPageSize] = useState(20);
  const [listPage, setListPage]         = useState(1);
  const [listShiftMap, setListShiftMap] = useState({});
  
  const LIST_COLUMNS = [
    { key: "scheduledInDate",  value: "scheduledInDate",  label: "出勤日（予定）" },
    { key: "actualInDate",     value: "actualInDate",     label: "出勤日（実績）" },
    { key: "scheduledIn",      value: "scheduledIn",      label: "出勤時刻（予定）" },
    { key: "actualIn",         value: "actualIn",         label: "出勤時刻（実績）" },
    { key: "actualInRounded",  value: "actualInRounded",  label: "出勤時刻" },
    { key: "inOvertimeTime",   value: "inOvertimeTime",   label: "出勤前残業時間" },
    { key: "scheduledOutDate", value: "scheduledOutDate", label: "退勤日（予定）" },
    { key: "actualOutDate",    value: "actualOutDate",    label: "退勤日（実績）" },
    { key: "scheduledOut",     value: "scheduledOut",     label: "退勤時刻（予定）" },
    { key: "actualOut",        value: "actualOut",        label: "退勤時刻（実績）" },
    { key: "actualOutRounded", value: "actualOutRounded", label: "退勤時刻" },
    { key: "outOvertimeTime",  value: "outOvertimeTime",  label: "退勤後残業時間" },
    { key: "actualWorkTime",   value: "actualWorkTime",   label: "拘束時間" },
    { key: "breakStart",       value: "breakStart",       label: "休憩開始時刻" },
    { key: "breakEnd",         value: "breakEnd",         label: "休憩終了時刻" },
    { key: "scheduledBreak",   value: "scheduledBreak",   label: "休憩時間（予定）" },
    { key: "actualBreakTime",  value: "actualBreakTime",  label: "休憩時間（実績）" },
    { key: "workTime",         value: "workTime",         label: "実働時間" },
    { key: "overtimeTime",     value: "overtimeTime",     label: "残業時間（合計）" },
    { key: "fixedOvertime",    value: "fixedOvertime",    label: "残業（所定超過）" },
    { key: "shiftPlan",        value: "shiftPlan",        label: "シフト（予定）" },
  ];
  const [visibleListCols, setVisibleListCols] = useState(() => {
    const saved = loadFilterSet("attListCols");
    if (!saved) return new Set(LIST_COLUMNS.map(c => c.key));
    // колонка 残業（所定超過）добавлена 2026-10-28 — включаем её один раз
    try {
      if (!localStorage.getItem("attListFixedOtAdded")) {
        saved.add("fixedOvertime");
        localStorage.setItem("attListFixedOtAdded", "1");
      }
    } catch { /* ignore */ }
    return saved;
  });

  /* ── persist ── */
  useEffect(() => { localStorage.setItem("attPageMode", pageMode); }, [pageMode]);
  useEffect(() => { localStorage.setItem("attListMode", listMode); }, [listMode]);
  useEffect(() => { localStorage.setItem("attListDay",  listDay);  }, [listDay]);
  useEffect(() => { localStorage.setItem("attListYm",   listYm);   }, [listYm]);
  useEffect(() => { localStorage.setItem("attListWeek", listWeek); }, [listWeek]);
  useEffect(() => { if (listPeriodFrom) localStorage.setItem("attListPeriodFrom", listPeriodFrom); }, [listPeriodFrom]);
  useEffect(() => { if (listPeriodTo)   localStorage.setItem("attListPeriodTo",   listPeriodTo);   }, [listPeriodTo]);
  useEffect(() => { saveFilterSet("attListCols", visibleListCols); }, [visibleListCols]);
  useEffect(() => { saveFilterSet("attListFilterStaff", listSelectedStaff); }, [listSelectedStaff]);

  function handleListColToggle(key) {
    setVisibleListCols(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });
  }
  function handleListColToggleAll(allKeys, allOn) {
    setVisibleListCols(allOn ? new Set(allKeys) : new Set());
  }
  useEffect(() => { localStorage.setItem("attViewMode",      viewMode);     }, [viewMode]);
  useEffect(() => { localStorage.setItem("attSelectedMonth", ym);           }, [ym]);
  useEffect(() => { localStorage.setItem("attSelectedWeek",  selectedWeek); }, [selectedWeek]);
  useEffect(() => { if (periodFrom) localStorage.setItem("attRangeFrom", periodFrom); }, [periodFrom]);
  useEffect(() => { if (periodTo)   localStorage.setItem("attRangeTo",   periodTo);   }, [periodTo]);
  useEffect(() => { saveFilterSet("attFilterPos",    visiblePositions);  }, [visiblePositions]);
  useEffect(() => { saveFilterSet("attFilterDept",   visibleDepartments);}, [visibleDepartments]);
  useEffect(() => { saveFilterSet("attFilterStatus", visibleStatuses);   }, [visibleStatuses]);
  useEffect(() => { saveFilterSet("attFilterColor", visibleColors); }, [visibleColors]);
  useEffect(() => { saveFilterSet("attRowVisibility", visibleRows); }, [visibleRows]);
  useEffect(() => {
    try { localStorage.setItem("attShowColors", showColors ? "1" : "0"); } catch { /* ignore */ }
  }, [showColors]);

  /* ── displayDates ── */
  const displayDates = useMemo(() => {
    if (viewMode === "week") {
      return Array.from({ length: 7 }, (_, i) => addDays(selectedWeek, i));
    }
    if (viewMode === "period") {
      const days = periodDays(periodFrom, periodTo);
      if (days < 7 || days > 35) return [];
      const dates = [];
      const cur = new Date(periodFrom);
      const end = new Date(periodTo);
      while (cur <= end) {
        dates.push(cur.toISOString().slice(0, 10));
        cur.setDate(cur.getDate() + 1);
      }
      return dates;
    }
    const total = daysInMonth(ym);
    return Array.from({ length: total }, (_, i) => dateStr(ym, i + 1));
  }, [viewMode, selectedWeek, periodFrom, periodTo, ym]);

  /* ── load ── */
  const load = useCallback(async (silent = false) => {
    if (displayDates.length === 0) return;
    if (!silent) { setLoading(true); setErr(null); }
    try {
      const from = displayDates[0];
      const to   = displayDates[displayDates.length - 1];

      const [recs, emps, depts, shiftData, brRules, notes, statuses] = await Promise.all([
        api.attendanceRecords(from, to),
        api.managerEmployeesList(),
        api.settingsDepartmentsList(),
        api.managerRange(from, to),
        api.settingsBreakRulesList().catch(() => []),
        api.attendanceNotes(from, to).catch(() => []),
        api.settingsAttendanceStatusesList().catch(() => []),
      ]);

      const posMap = {}, deptsMap = {};
      emps.forEach(e => {
        posMap[e.id]   = e.position || "";
        deptsMap[e.id] = (e.departments || []).map(d => d.name);
      });
      setPositions(posMap);
      setStaffDepts(deptsMap);
      setDepartments(Array.isArray(depts) ? depts : []);

      const activeStaff = Array.isArray(emps)
        ? emps.filter(e => e.role === "STAFF" || e.role === "MANAGER")
        : [];
      setStaff(activeStaff);

      const allPosSet  = new Set(activeStaff.map(s => posMap[s.id] || "").filter(Boolean));
      const savedPos  = loadFilterSet("attFilterPos");
      const savedDept = loadFilterSet("attFilterDept");
      setVisiblePositions(savedPos  && savedPos.size  > 0 ? savedPos  : allPosSet);
      const allDeptSet = new Set(activeStaff.flatMap(s => deptsMap[s.id] || []));
      setVisibleDepartments(savedDept && savedDept.size > 0 ? savedDept : allDeptSet);

      setRecords(Array.isArray(recs) ? recs : []);
      setBreakRules(Array.isArray(brRules) ? brRules : []);
      setAttStatuses(Array.isArray(statuses) ? statuses : []);
      const nm = {};
      (Array.isArray(notes) ? notes : []).forEach(n => {
        nm[`${n.userId}_${n.workDate}`] = { statusId: n.statusId, label: n.label };
      });
      setNotesMap(nm);
      const sm = {};
      for (const week of (shiftData || [])) {
        for (const row of (week.rows || [])) {
          for (const day of (row.days || [])) {
            if (!day.off && day.slots && day.slots.length > 0) {
              const starts = day.slots.map(s => s.startTime).filter(Boolean).sort();
              const ends   = day.slots.map(s => s.endTime).filter(Boolean).sort();
              sm[`${row.userId}_${day.date}`] = {
                startTime: starts[0],
                endTime:   ends[ends.length - 1],
                slots:     day.slots,
              };
            }
          }
        }
      }
      setShiftMap(sm);
    } catch (e) {
      setErr(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [displayDates]);

  useEffect(() => { load(false); }, [displayDates]);

  /* ── リスト表示: デフォルトで全スタッフ選択 ── */
  useEffect(() => {
    if (staff.length > 0 && listSelectedStaff.size === 0 && !listSearched) {
      setListSelectedStaff(new Set(staff.map(s => s.id)));
    }
  }, [staff]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleListStaffToggle(id) {
    setListSelectedStaff(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  function handleListStaffToggleAll(allKeys, allOn) {
    setListSelectedStaff(allOn ? new Set(allKeys) : new Set());
  }

  /* ── リスト表示の期間（月/週/期間） ── */
  const listWeekOptions = useMemo(() => weeksInMonth(listYm), [listYm]);
  const listPDays  = periodDays(listPeriodFrom, listPeriodTo);
  const listPOk    = listPDays >= 1 && listPDays <= 90;
  const listPWarn  = listPeriodFrom && listPeriodTo && !listPOk
    ? (listPDays < 1 ? "期間を正しく指定してください" : "90日以内を指定してください")
    : null;

    const listRange = useMemo(() => {
      if (listMode === "day") {
        return { from: listDay, to: listDay };
      }
      if (listMode === "week") {
        return { from: listWeek, to: addDays(listWeek, 6) };
      }
      if (listMode === "period") {
        if (!listPeriodFrom || !listPeriodTo || !listPOk) return { from: "", to: "" };
        return { from: listPeriodFrom, to: listPeriodTo };
      }
      const total = daysInMonth(listYm);
      return { from: dateStr(listYm, 1), to: dateStr(listYm, total) };
    }, [listMode, listDay, listYm, listWeek, listPeriodFrom, listPeriodTo, listPOk]);

  async function loadListData() {
    if (!listRange.from || !listRange.to) return;
    setListLoading(true); setListErr(null); setListSearched(true);
    try {
      const [recs, shiftData] = await Promise.all([
        api.attendanceRecords(listRange.from, listRange.to),
        api.managerRange(listRange.from, listRange.to).catch(() => []),
      ]);
      setListRecords(Array.isArray(recs) ? recs : []);

      const sm = {};
      for (const week of (shiftData || [])) {
        for (const row of (week.rows || [])) {
          for (const day of (row.days || [])) {
            if (!day.off && day.slots && day.slots.length > 0) {
              const starts = day.slots.map(s => s.startTime).filter(Boolean).sort();
              const ends   = day.slots.map(s => s.endTime).filter(Boolean).sort();
              sm[`${row.userId}_${day.date}`] = {
                startTime: starts[0],
                endTime:   ends[ends.length - 1],
                slots:     day.slots,
              };
            }
          }
        }
      }
      setListShiftMap(sm);
    } catch (e) {
      setListErr(e.message);
    } finally {
      setListLoading(false);
    }
  }

  // Автозагрузка при выборе месяца/недели (диапазон всегда валиден);
  // для 期間 — только по кнопке「表示」, т.к. диапазон может быть невалиден
  useEffect(() => {
    if (pageMode !== "list") return;
    if (listMode === "period") return;
    loadListData();
  }, [pageMode, listMode, listDay, listYm, listWeek]); // eslint-disable-line react-hooks/exhaustive-deps

  function listSortValue(fieldKey, s) {
    switch (fieldKey) {
      case "userName":         return s.userName || null;
      case "scheduledInDate":  return s.slot ? s.workDate : null;
      case "actualInDate":     return s.clockIn ? jstDateStr(s.clockIn) : null;
      case "inOvertimeTime":   return calcInOvertimeMinutes(s, s.slot, s.workDate);
      case "scheduledOutDate": return scheduledOutDateStr(s.workDate, s.slot);
      case "actualOutDate":    return s.clockOut ? jstDateStr(s.clockOut) : null;
      case "outOvertimeTime":  return calcOutOvertimeMinutes(s, s.slot, s.workDate);
      case "overtimeTime":     return calcTotalOvertimeMinutes(
                                  calcInOvertimeMinutes(s, s.slot, s.workDate),
                                  calcOutOvertimeMinutes(s, s.slot, s.workDate)
                                );
      case "fixedOvertime":    return calcFixedOvertimeMinutes(s);
      default:                 return null;
    }
  }
  function listSortFn(a, b) {
    const va = listSortValue(listSortConfig.field, a);
    const vb = listSortValue(listSortConfig.field, b);
    const aNull = va === null || va === undefined;
    const bNull = vb === null || vb === undefined;
    let cmp;
    if (aNull && bNull) cmp = 0;
    else if (aNull) cmp = 1;
    else if (bNull) cmp = -1;
    else if (typeof va === "number" && typeof vb === "number") cmp = va - vb;
    else cmp = String(va).localeCompare(String(vb), "ja");
    return listSortConfig.dir === "asc" ? cmp : -cmp;
  }

  const listSessions = useMemo(() => {
    const byUser = {};
    listRecords.forEach(r => {
      if (!byUser[r.userId]) byUser[r.userId] = [];
      byUser[r.userId].push(r);
    });

    const out = [];
    Object.entries(byUser).forEach(([uid, recs]) => {
      const sorted = [...recs].sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
      let cur = null;
      const rawSessions = [];
      for (const r of sorted) {
        if (r.recordType === "CLOCK_IN") {
          if (cur) rawSessions.push(cur);
          cur = { userId: Number(uid), userName: r.userName, workDate: r.workDate, clockIn: r.recordedAt, clockOut: null, breakStart: null, breakEnd: null };
        } else if (cur) {
          if (r.recordType === "BREAK_START") cur.breakStart = r.recordedAt;
          if (r.recordType === "BREAK_END")   cur.breakEnd   = r.recordedAt;
          if (r.recordType === "CLOCK_OUT") { cur.clockOut = r.recordedAt; cur.autoBreakMinutes = r.autoBreakMinutes ?? null; rawSessions.push(cur); cur = null; }
        }
      }
      if (cur) rawSessions.push(cur);

      // Группируем по дню — плановые слоты сопоставляются в рамках одного дня
      const byDate = {};
      rawSessions.forEach(s => {
        if (!byDate[s.workDate]) byDate[s.workDate] = [];
        byDate[s.workDate].push(s);
      });

      Object.entries(byDate).forEach(([wd, daySessions]) => {
        const shift = listShiftMap[`${uid}_${wd}`];
        const matched = matchSessionsToSlots(daySessions, shift?.slots || []);
        matched.forEach(({ session, slot }) => {
          const info = computeSessionOfficial(session, slot, wd, breakRules);
          out.push({ ...session, slot, info });
        });
      });
    });

    return out
      .filter(s => listSelectedStaff.size === 0 || listSelectedStaff.has(s.userId))
      .sort(listSortFn);
  }, [listRecords, listSelectedStaff, listSortConfig, listShiftMap, breakRules]);

  useEffect(() => { setListPage(1); }, [listSessions.length, listPageSize, listSortConfig, listSelectedStaff]);

  const listTotalPages = Math.max(1, Math.ceil(listSessions.length / listPageSize));
  const listPageClamped = Math.min(listPage, listTotalPages);
  const listPagedSessions = useMemo(() => {
    const start = (listPageClamped - 1) * listPageSize;
    return listSessions.slice(start, start + listPageSize);
  }, [listSessions, listPageClamped, listPageSize]);

  function calcSessionMinutes(s) {
    if (!s.clockIn || !s.clockOut) return null;
    let mins = Math.round((new Date(s.clockOut) - new Date(s.clockIn)) / 60000);
    if (s.breakStart && s.breakEnd) {
      mins -= Math.round((new Date(s.breakEnd) - new Date(s.breakStart)) / 60000);
    }
    return mins > 0 ? mins : 0;
  }
  function fmtWorkMinutes(mins) {
    if (mins === null) return "―";
    const h = Math.floor(mins / 60), m = mins % 60;
    return `${h}時間${m}分`;
  }
  function fmtTimeOnly(instant) {
    if (!instant) return "--:--";
    return new Date(instant).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" });
  }
  // 休憩（実績）= пробитый перерыв, округлённый ВВЕРХ до 30 минут (минимум 30):
  // 1〜30分 → 30, 31〜60分 → 60, 61〜90分 → 90 … Не пробивал — null (берётся перерыв по 休憩ルール)
  function rawBreakMinutes(session) {
    if (!session.breakStart || !session.breakEnd) return null;
    // считаем по минутам, как время видно на экране (секунды отбрасываем: 13:56:50〜14:26:10 = 30分)
    const toMin = iso => Math.floor(new Date(iso).getTime() / 60000);
    const mins = toMin(session.breakEnd) - toMin(session.breakStart);
    return Math.max(Math.ceil(mins / 30), 1) * 30;
  }
  // 拘束時間 = 出勤時刻（丸め後）から退勤時刻（丸め後）までの時間（休憩を含む、差し引かない）
  function rawActualGrossMinutes(session) {
    if (!session.clockIn || !session.clockOut) return null;
    const roundedIn  = roundUpHalfHour(session.clockIn);
    const roundedOut = roundDownHalfHour(session.clockOut);
    const mins = Math.round((roundedOut - roundedIn) / 60000);
    return mins > 0 ? mins : 0;
  }
  // 実働時間 = 拘束時間 − 休憩時間（実績）
  function rawActualWorkedMinutes(session) {
    const gross = rawActualGrossMinutes(session);
    if (gross === null) return null;
    const raw = rawBreakMinutes(session);
    const brk = raw !== null ? raw : (session.info?.officialBreakMinutes ?? 0);
    const mins = gross - brk;
    return mins > 0 ? mins : 0;
  }
  // リスト: 残業（所定超過）= 実働時間 − 所定労働時間（設定）, по строке-смене
  function calcFixedOvertimeMinutes(session) {
    if (otThreshold === null) return null;
    const worked = rawActualWorkedMinutes(session);
    return worked === null ? null : Math.max(worked - otThreshold, 0);
  }
  // 予定の出退勤時刻（Date, nextDay跨ぎ考慮）を返す。planなしなら {planStart:null, planEnd:null}
  function computePlanBounds(slot, workDate) {
    if (!slot) return { planStart: null, planEnd: null };
    let planStart = planTimeToDate(workDate, slot.startTime);
    let planEnd   = planTimeToDate(workDate, slot.endTime);
    if (planStart && planEnd && (slot.nextDay || planEnd <= planStart)) {
      planEnd = new Date(planEnd.getTime() + 24 * 60 * 60 * 1000);
    }
    return { planStart, planEnd };
  }

  // 出勤残業時間 = 予定出勤 − 出勤時間（丸め後）。早く来たら＋、遅刻なら−
  function calcInOvertimeMinutes(session, slot, workDate) {
    if (!slot || !session.clockIn) return null;
    const { planStart } = computePlanBounds(slot, workDate);
    if (!planStart) return null;
    const roundedIn = roundUpHalfHour(session.clockIn);
    return Math.round((planStart - roundedIn) / 60000);
  }

  // 退勤残業時間 = 退勤時間（丸め後） − 予定退勤。遅くまで残れば＋、早退なら−
  function calcOutOvertimeMinutes(session, slot, workDate) {
    if (!slot || !session.clockOut) return null;
    const { planEnd } = computePlanBounds(slot, workDate);
    if (!planEnd) return null;
    const roundedOut = roundDownHalfHour(session.clockOut);
    return Math.round((roundedOut - planEnd) / 60000);
  }

  function calcTotalOvertimeMinutes(inMin, outMin) {
    if (inMin === null || outMin === null) return null;
    return inMin + outMin;
  }

  function overtimeColorFor(mins) {
    return mins === null || mins === undefined ? "#cbd5e1" : mins > 0 ? "#dc2626" : mins < 0 ? "#2563eb" : "#64748b";
  }

  function fmtOvertimeMinutes(mins) {
    if (mins === null || mins === undefined || mins === 0) return "-";
    const sign = mins > 0 ? "+" : "-";
    const abs  = Math.abs(mins);
    const h = Math.floor(abs / 60), m = abs % 60;
    return `${sign}${h}時間${String(m).padStart(2, "0")}分`;
  }

  function fmtOvertimeMinutesPlain(mins) {
    if (mins === null || mins === undefined || mins === 0) return "-";
    const sign = mins > 0 ? "+" : "-";
    return `${sign}${Math.abs(mins)}分`;
  }
  function formatShiftTime(t) {
    if (!t) return "--:--";
    return typeof t === "string" ? t.slice(0, 5) : t;
  }

  function fmtDateWithWd(dateStr) {
    if (!dateStr) return "";
    const [y, m, d] = dateStr.split("-").map(Number);
    const wd = WD_JA[new Date(y, m - 1, d).getDay()];
    return `${dateStr}（${wd}）`;
  }
  // 実打刻のJST日付（YYYY-MM-DD）を取得 — 日付跨ぎのパンチも正しい日付になる
  function jstDateStr(iso) {
    if (!iso) return null;
    return new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  }
  // Instant(ISO) → datetime-local入力用の "YYYY-MM-DDTHH:mm"（JST基準、ブラウザのタイムゾーンに依存しない）
  function toJstDatetimeLocal(iso) {
    if (!iso) return "";
    const s = new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Tokyo" });
    return s.slice(0, 16).replace(" ", "T");
  }
  // datetime-local入力値 "YYYY-MM-DDTHH:mm"（JST基準として明示的に解釈）→ ISO(UTC)文字列
  function fromJstDatetimeLocal(value) {
    if (!value) return null;
    return new Date(`${value}:00+09:00`).toISOString();
  }
  // 退勤予定の日付 — nextDayフラグ、または終了時刻が開始時刻以前なら翌日扱い
  function scheduledOutDateStr(workDate, slot) {
    if (!slot || !slot.startTime || !slot.endTime) return null;
    const startMin = toMinutesOfDay(slot.startTime);
    const endMin   = toMinutesOfDay(slot.endTime);
    const nd = slot.nextDay || (startMin !== null && endMin !== null && endMin <= startMin);
    return nd ? addDays(workDate, 1) : workDate;
  }

  async function handleListExport() {
    if (!listRange.from || !listRange.to) return;
    setReportLoading(true);
    try {
      await api.reportAttendanceSessions(listRange.from, listRange.to, [...listSelectedStaff], [...visibleListCols], otThreshold);
    } catch (e) {
      setAlertMsg("レポートの生成に失敗しました: " + e.message);
    } finally {
      setReportLoading(false);
    }
  }

  /* ── options ── */
  const monthOptions = useMemo(() => {
    const opts = [], now = new Date();
    for (let delta = -12; delta <= 12; delta++) {
      const d   = new Date(now.getFullYear(), now.getMonth() + delta, 1);
      const val = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`;
      opts.push({ val, label: `${d.getFullYear()}年 ${MONTHS_JA[d.getMonth()]}` });
    }
    return opts;
  }, []);
  const yearOptions = useMemo(() => [...new Set(monthOptions.map(o => o.val.split("-")[0]))], [monthOptions]);
  const weekOptions = useMemo(() => weeksInMonth(ym), [ym]);

  /* ── filter logic ── */
  const positionOptions = useMemo(() =>
    [...new Set(staff.map(s => positions[s.id] || "").filter(Boolean))].sort((a, b) => a.localeCompare(b, "ja")),
    [staff, positions]
  );
  const staffByPosition = useMemo(() =>
    visiblePositions.size === 0 ? [] : staff.filter(s => visiblePositions.has(positions[s.id] || "")),
    [staff, positions, visiblePositions]
  );
  const availableDeptNames = useMemo(() =>
    new Set(staffByPosition.flatMap(s => staffDepts[s.id] || [])),
    [staffByPosition, staffDepts]
  );
  const allDepartmentItems = useMemo(() =>
    departments.filter(d => availableDeptNames.has(d.name)).map(d => ({ value: d.name, label: d.name })),
    [departments, availableDeptNames]
  );
  const staffByDept = useMemo(() => {
    if (visiblePositions.size === 0) return [];
    if (allDepartmentItems.length > 0) {
      if (visibleDepartments.size === 0) return [];
      return staffByPosition.filter(s =>
        (staffDepts[s.id] || []).some(d => visibleDepartments.has(d))
      );
    }
    return [...staffByPosition];
  }, [staffByPosition, staffDepts, visibleDepartments, allDepartmentItems, visiblePositions]);

  /* ── records helpers ── */
  const getRecordsForDay = useCallback((userId, date) => {
    return records.filter(r => r.userId === userId && r.workDate === date)
      .sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
  }, [records]);

  const getCellStatus = useCallback((dayRecs) => {
    if (dayRecs.length === 0) return null;
    const types = dayRecs.map(r => r.recordType);
    if (types.includes("CLOCK_OUT")) return "finished";
    if (types.includes("BREAK_START") && !types.includes("BREAK_END")) return "break";
    if (types.includes("CLOCK_IN")) return "working";
    return null;
  }, []);

  const sessionsByUserDate = useMemo(() => buildSessionsFromRecords(records), [records]);

  function getSessionsForDay(userId, date) {
    return sessionsByUserDate[userId]?.[date] || [];
  }

  function maxSessionsForStaff(userId) {
    let max = 1;
    displayDates.forEach(date => {
      const cnt = getSessionsForDay(userId, date).length;
      if (cnt > max) max = cnt;
    });
    return max;
  }

  // 実働 за день (сумма закрытых смен). null — в этот день нет ни одной закрытой смены
  function calcDayWorkMinutes(userId, date) {
    const sessions = getSessionsForDay(userId, date);
    if (sessions.length === 0) return null;
    const shift = shiftMap[`${userId}_${date}`];
    const matched = matchSessionsToSlots(sessions, shift?.slots || []);
    let total = null;
    matched.forEach(({ session, slot }) => {
      if (!session.clockOut) return;
      const info = computeSessionOfficial(session, slot, date, breakRules);
      const grossMin = rawActualGrossMinutes(session);
      if (grossMin === null) return;
      const rawBrk = rawBreakMinutes(session);
      const brkMin = rawBrk !== null ? rawBrk : (info?.officialBreakMinutes ?? 0);
      total = (total || 0) + Math.max(grossMin - brkMin, 0);
    });
    return total;
  }

  // 残業 за день = 実働 за день − 所定労働時間（設定）, не меньше 0. null — нет данных или настройка не загружена
  function calcDayOvertimeMinutes(userId, date) {
    if (otThreshold === null) return null;
    const work = calcDayWorkMinutes(userId, date);
    return work === null ? null : Math.max(work - otThreshold, 0);
  }

  function calcOvertimeTotalMinutes(userId) {
    if (otThreshold === null) return null;
    return displayDates.reduce((sum, date) => sum + (calcDayOvertimeMinutes(userId, date) || 0), 0);
  }

  function calcActualWorkMinutes(userId) {
    return displayDates.reduce((sum, date) => sum + (calcDayWorkMinutes(userId, date) || 0), 0);
  }

  // 合計 по строкам: 拘束 / 休憩 / 実働 за период (только закрытые смены — как в ячейках дня)
  function calcPeriodTotals(userId) {
    let gross = 0, brk = 0, work = 0;
    displayDates.forEach(date => {
      const sessions = getSessionsForDay(userId, date);
      if (sessions.length === 0) return;
      const shift = shiftMap[`${userId}_${date}`];
      matchSessionsToSlots(sessions, shift?.slots || []).forEach(({ session, slot }) => {
        if (!session.clockOut) return;
        const grossMin = rawActualGrossMinutes(session);
        if (grossMin === null) return;
        const info   = computeSessionOfficial(session, slot, date, breakRules);
        const rawBrk = rawBreakMinutes(session);
        const brkMin = rawBrk !== null ? rawBrk : (info?.officialBreakMinutes ?? 0);
        gross += grossMin;
        brk   += brkMin;
        work  += Math.max(grossMin - brkMin, 0);
      });
    });
    return { gross, break: brk, work };
  }

  // 公休 — дни периода без смены в シフト管理 (公休 или смена не задана) — так же считает 公休日数 в シフト管理
  // 公休 — дни периода без 出勤 (по факту 打刻, а не по シフト管理).
  // День = рабочая дата смены (дата 出勤): ночная смена 22:00〜翌7:00 — это один рабочий день,
  // утро следующего дня (только 退勤) рабочим не считается
  function countOffDays(userId) {
    return displayDates.filter(date => getSessionsForDay(userId, date).length === 0).length;
  }

  function sortFn(a, b) {
    if (sortConfig.field === "sortOrder") {
      return (sortConfig.dir === "asc" ? 1 : -1) * ((a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    }
    let va = "", vb = "";
    if (sortConfig.field === "name")       { va = a.fullName; vb = b.fullName; }
    if (sortConfig.field === "position")   { va = positions[a.id] || ""; vb = positions[b.id] || ""; }
    if (sortConfig.field === "department") {
      va = (staffDepts[a.id] || [])[0] || "";
      vb = (staffDepts[b.id] || [])[0] || "";
    }
    return (sortConfig.dir === "asc" ? 1 : -1) * va.localeCompare(vb, "ja");
  }

  const filteredStaff = useMemo(() => [...staffByDept].sort(sortFn), [staffByDept, sortConfig]);

  const filteredStaffByStatus = useMemo(() => {
    return filteredStaff
      .filter(s => showInactive || s.active)
      .filter(s => {
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          return (s.fullName || "").toLowerCase().includes(q) ||
                 (s.fullNameKana || "").toLowerCase().includes(q);
        }
        return true;
      })
      .filter(s => {
        // фильтр по статусу (出勤中 etc)
        const statusMatch = displayDates.some(date => {
          const dayRecs = getRecordsForDay(s.id, date);
          const status  = getCellStatus(dayRecs);
          if (!status) return visibleStatuses.has("none");
          return visibleStatuses.has(status);
        });
        if (!statusMatch) return false;
  
        // фильтр по цвету
        const allColors = new Set(COLOR_FILTER_ITEMS.map(i => i.value));
        const isAllColors = allColors.size === visibleColors.size && [...allColors].every(c => visibleColors.has(c));
        if (isAllColors) return true;
  
        return displayDates.some(date => {
          const colorStatus = getRowColorStatus(s.id, date);
          if (!colorStatus) return visibleColors.has("blue") &&
            !!shiftMap[`${s.id}_${date}`] &&
            !getRecordsForDay(s.id, date).find(r => r.recordType === "CLOCK_IN");
          return visibleColors.has(colorStatus);
        });
      });
  }, [filteredStaff, displayDates, visibleStatuses, visibleColors, getRecordsForDay, getCellStatus, showInactive, searchQuery, shiftMap]);

  /* ── filter handlers ── */
  function recalcDepts(newVis) {
    const staffAfterPos = staff.filter(s => newVis.has(positions[s.id] || ""));
    setVisibleDepartments(new Set(staffAfterPos.flatMap(s => staffDepts[s.id] || [])));
  }
  function handlePosToggle(name) {
    const next = new Set(visiblePositions);
    next.has(name) ? next.delete(name) : next.add(name);
    setVisiblePositions(next); recalcDepts(next);
  }
  function handlePosToggleAll(allKeys, allOn) {
    const next = allOn ? new Set(allKeys) : new Set();
    setVisiblePositions(next); recalcDepts(next);
  }
  function handleDeptToggle(name) {
    setVisibleDepartments(prev => { const n = new Set(prev); n.has(name) ? n.delete(name) : n.add(name); return n; });
  }
  function handleDeptToggleAll(allKeys, allOn) {
    setVisibleDepartments(allOn ? new Set(allKeys) : new Set());
  }
  function handleStatusToggle(name) {
    setVisibleStatuses(prev => { const n = new Set(prev); n.has(name) ? n.delete(name) : n.add(name); return n; });
  }
  function handleStatusToggleAll(allKeys, allOn) {
    setVisibleStatuses(allOn ? new Set(allKeys) : new Set());
  }
  function handleColorToggle(name) {
    setVisibleColors(prev => { const n = new Set(prev); n.has(name) ? n.delete(name) : n.add(name); return n; });
  }
  function handleColorToggleAll(allKeys, allOn) {
    setVisibleColors(allOn ? new Set(allKeys) : new Set());
  }
  // 表示行: хотя бы одна строка должна оставаться
  function handleRowToggle(key) {
    setVisibleRows(prev => {
      const n = new Set(prev);
      if (n.has(key)) {
        if (n.size === 1) return prev;
        n.delete(key);
      } else {
        n.add(key);
      }
      return n;
    });
  }
  function handleRowToggleAll(allKeys, turnOn) {
    if (!turnOn) return;
    setVisibleRows(new Set(allKeys));
  }
  const sessionRowKeys = SESSION_ROW_KEYS.filter(k => visibleRows.has(k));
  const showNoteRow    = visibleRows.has("note");
  const showOtRow      = visibleRows.has("overtime");
  function handleReset() {
    localStorage.removeItem("attFilterPos");
    localStorage.removeItem("attFilterDept");
    localStorage.removeItem("attFilterStatus");
    localStorage.removeItem("attFilterColor");
    setVisiblePositions(new Set(positionOptions));
    setVisibleDepartments(new Set(departments.map(d => d.name)));
    setVisibleStatuses(new Set(STATUS_FILTER_ITEMS.map(i => i.value)));
    setVisibleColors(new Set(COLOR_FILTER_ITEMS.map(i => i.value)));
    setColVisibility({ number: true, position: true, department: true });   // 表示列 — тоже сбрасываем
  }

  const _f1 = positionOptions.some(p => !visiblePositions.has(p));
  const _f2 = allDepartmentItems.some(d => !visibleDepartments.has(d.value));
  const _f3 = STATUS_FILTER_ITEMS.some(i => !visibleStatuses.has(i.value));
  const _f4 = COLOR_FILTER_ITEMS.some(i => !visibleColors.has(i.value));
  const _f5 = COL_ITEMS.some(c => !colVisibility[c.value]);   // 表示列
  const isFiltered = _f1 || _f2 || _f3 || _f4 || _f5;

  /* ── period validation ── */
  const pDays    = periodDays(periodFrom, periodTo);
  const periodOk = pDays >= 7 && pDays <= 35;
  const periodWarn = periodFrom && periodTo && !periodOk
    ? (pDays < 7 ? "7日以上を指定してください" : "35日以内を指定してください")
    : null;


  function toMinutes(timeStr) {
    if (!timeStr) return null;
    const [h, m] = timeStr.slice(0, 5).split(":").map(Number);
    return h * 60 + m;
  }

  // function getInColor(userId, date) {
  //   const dayRecs = getRecordsForDay(userId, date);
  //   const shift   = shiftMap[`${userId}_${date}`];
  //   const clockIn = dayRecs.find(r => r.recordType === "CLOCK_IN");
  
  //   if (!clockIn) return null;
  //   if (!shift)   return "#f1f5f9"; // серый — пришёл без смены
  
  //   const shiftStart = toMinutes(shift.startTime);
  //   const t = new Date(clockIn.recordedAt);
  //   const inMin = t.getHours() * 60 + t.getMinutes();
  
  //   return inMin >= shiftStart ? "#fee2e2" : "#dcfce7"; // красный / зелёный
  // }
  
  // function getOutColor(userId, date) {
  //   const dayRecs  = getRecordsForDay(userId, date);
  //   const shift    = shiftMap[`${userId}_${date}`];
  //   const clockOut = dayRecs.find(r => r.recordType === "CLOCK_OUT");
  
  //   if (!clockOut) return null; // нет退勤 — null
  //   if (!shift)    return "#f1f5f9"; // серый
  
  //   const shiftEnd = toMinutes(shift.endTime);
  //   const t = new Date(clockOut.recordedAt);
  //   const outMin = t.getHours() * 60 + t.getMinutes();
  
  //   return outMin >= shiftEnd ? "#dcfce7" : "#fef9c3"; // зелёный / жёлтый
  // }

  function getRowColorStatus(userId, date) {
    const shift    = shiftMap[`${userId}_${date}`];
    const sessions = getSessionsForDay(userId, date);

    if (shift && sessions.length === 0) return "blue"; // запланировано, но ещё не пришёл
    if (!shift && sessions.length > 0)  return "gray";  // пришёл без плана
    if (sessions.length === 0) return null;

    const matched = matchSessionsToSlots(sessions, shift?.slots || []);
    const first = matched[0];
    if (!first) return null;

    const info = computeSessionOfficial(first.session, first.slot, date, breakRules);
    if (!info.hasPlan) return "gray";
    if (info.lateIn) return "red";
    if (first.session.clockOut && info.earlyOut) return "yellow";
    return "green";
  }

  /* ── 勤務状況: сохранение пометки (оптимистично, с откатом при ошибке) ── */
  async function handleNoteChange(userId, date, value) {
    if (value === "__keep") return; // выбрана старая (удалённая/переименованная) пометка — ничего не меняем
    const key      = `${userId}_${date}`;
    const prev     = notesMap[key];
    const statusId = value ? Number(value) : null;
    const st       = attStatuses.find(x => x.id === statusId);

    setNotesMap(m => {
      const n = { ...m };
      if (statusId) n[key] = { statusId, label: st?.name || "" };
      else delete n[key];
      return n;
    });
    try {
      await api.attendanceNoteSet({ userId, workDate: date, statusId });
    } catch (e) {
      setNotesMap(m => {
        const n = { ...m };
        if (prev) n[key] = prev; else delete n[key];
        return n;
      });
      setAlertMsg("勤務状況の保存に失敗しました: " + e.message);
    }
  }

  async function handleReport() {
    if (displayDates.length === 0) {
      setAlertMsg("期間を正しく設定してください");
      return;
    }
    if (filteredStaffByStatus.length === 0) {
      setAlertMsg("出力対象のスタッフがいません");
      return;
    }
    setReportLoading(true);
    try {
      // Всё «как на экране»: сотрудники и их порядок, колонки, строки, цветовые подсказки
      await api.reportAttendanceTimesheetFiltered(
        displayDates[0],
        displayDates[displayDates.length - 1],
        filteredStaffByStatus.map(s => s.id),
        {
          columns:    COL_ITEMS.map(c => c.value).filter(k => colVisibility[k]),
          rows:       ROW_ITEMS.map(i => i.value).filter(k => visibleRows.has(k)),
          showColors,
          overtimeThresholdMinutes: otThreshold,   // null — строки 残業 в Excel не будет
        }
      );
    } catch (e) {
      setAlertMsg("レポートの生成に失敗しました: " + e.message);
    } finally {
      setReportLoading(false);
    }
  }

  /* ── окно 打刻: открытие / закрытие ── */
  function closeDetail() {
    setDetailPopup(null); setEditRecord(null); setEditErr(null); setDeleteErr(null);
  }
  function startEditRecord(r) {
    const local = toJstDatetimeLocal(r.recordedAt); // "YYYY-MM-DDTHH:mm" (JST)
    setEditErr(null);
    setEditRecord({
      id: r.id,
      recordType: r.recordType,
      date: local.slice(0, 10),
      time: local.slice(11, 16),
      note: r.note || "",
    });
  }
  // Esc: в редактировании — назад к списку, в просмотре — закрыть окно
  useEffect(() => {
    if (!detailPopup || confirmDelete || photoPopup) return;
    function onKey(e) {
      if (e.key !== "Escape" || editLoading) return;
      if (editRecord) { setEditRecord(null); setEditErr(null); }
      else closeDetail();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [detailPopup, editRecord, confirmDelete, photoPopup, editLoading]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!confirmDelete) return;
    function onKey(e) { if (e.key === "Escape" && deletingId == null) setConfirmDelete(null); }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmDelete, deletingId]);

  // Переход в シフト管理 на месяц этого дня + сразу открыть окно смены сотрудника
  function goToShiftDay(userId, date) {
    try {
      localStorage.setItem("managerViewMode", "month");
      localStorage.setItem("managerSelectedMonth", date.slice(0, 7));
      sessionStorage.setItem("mgrJumpTo", JSON.stringify({ userId, date }));
    } catch { /* ignore */ }
    closeDetail();
    onNavigate("SHIFTS");
  }

  /* ── delete ── */
  async function handleDeleteRecord(record) {
    setDeletingId(record.id); setDeleteErr(null);
    try {
      await api.attendanceDelete(record.id);
      await load(true);
      setDetailPopup(prev => prev ? {
        ...prev,
        dayRecords: prev.dayRecords.filter(r => r.id !== record.id),
      } : prev);
    } catch (e) {
      setDeleteErr(e.message);
    } finally {
      setDeletingId(null);
      setConfirmDelete(null);
    }
  }

  /* ── edit ── */
  async function handleEditSave() {
    if (!editRecord) return;
    setEditLoading(true); setEditErr(null);
    try {
      const updated = await api.attendanceEdit(editRecord.id, {
        recordType: editRecord.recordType || null,
        recordedAt: fromJstDatetimeLocal(`${editRecord.date}T${editRecord.time}`),
        note:       editRecord.note || null,
      });
      await load(true);
      setDetailPopup(prev => prev ? {
        ...prev,
        dayRecords: prev.dayRecords.map(r => r.id === updated.id ? { ...r, ...updated } : r),
      } : prev);
      setEditRecord(null);
    } catch (e) {
      setEditErr(e.message);
    } finally {
      setEditLoading(false);
    }
  }

  function renderListTh(fieldKey, label) {
    const isActive = listSortConfig.field === fieldKey;
    return (
      <th key={fieldKey}
        onClick={() => setListSortConfig({
          field: fieldKey,
          dir: isActive ? (listSortConfig.dir === "asc" ? "desc" : "asc") : "asc",
        })}
        style={{
          padding: "10px 14px", textAlign: "left", borderBottom: "2px solid #dbe4f5",
          color: "#334155", fontWeight: 700, whiteSpace: "nowrap",
          cursor: "pointer", userSelect: "none",
        }}
      >
        {label}
        <span style={{ marginLeft: 4, fontSize: 11, color: isActive ? "#2F5496" : "#94a3b8" }}>
          {isActive ? (listSortConfig.dir === "asc" ? "↑" : "↓") : "↕"}
        </span>
      </th>
    );
  }

  /* ── period navigation (‹ ›) ── */
  function shiftPeriod(dir) {
    if (viewMode === "month") {
      const [y, m] = ym.split("-").map(Number);
      const d = new Date(y, m - 1 + dir, 1);
      setYm(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    } else if (viewMode === "week") {
      const ws = addDays(selectedWeek, dir * 7);
      setSelectedWeek(ws);
      setYm(ws.slice(0, 7));
    }
  }
  // リスト: ‹ › — день ±1, неделя ±7 дней, месяц ±1
  function shiftListPeriod(dir) {
    if (listMode === "month") {
      const [y, m] = listYm.split("-").map(Number);
      const d = new Date(y, m - 1 + dir, 1);
      setListYm(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    } else if (listMode === "week") {
      const ws = addDays(listWeek, dir * 7);
      setListWeek(ws);
      setListYm(ws.slice(0, 7));
    } else if (listMode === "day") {
      setListDay(addDays(listDay, dir));
    }
  }
  const listYearChoices = useMemo(() => {
    const set = new Set(yearOptions);
    set.add(listYm.split("-")[0]);
    return [...set].sort();
  }, [yearOptions, listYm]);
  const yearChoices = useMemo(() => {
    const set = new Set(yearOptions);
    set.add(ym.split("-")[0]);
    return [...set].sort();
  }, [yearOptions, ym]);

  const todayStr = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  const statusFiltered = _f3 || _f4;
  const rowsFiltered   = ROW_ITEMS.some(i => !visibleRows.has(i.value));
  const colsFiltered   = COL_ITEMS.some(c => !colVisibility[c.value]);
  const colSet         = new Set(COL_ITEMS.map(c => c.value).filter(k => colVisibility[k]));
  const toggleCol      = k => setColVisibility(v => ({ ...v, [k]: !v[k] }));
  const toggleAllCols  = (keys, on) => setColVisibility(v => ({ ...v, ...Object.fromEntries(keys.map(k => [k, on])) }));
  const sortChanged    = !(sortConfig.field === "sortOrder" && sortConfig.dir === "asc");

  /* ── render ── */
  return (
    <ManagerLayout name={getName()} view={view} onNavigate={onNavigate} onLogout={onLogout}>
      <div className={styles.page}>
        <div className={styles.card}>

          {/* ══ Шапка, строка 1: режим + действия ══ */}
          <div className={styles.headRow}>
            <div className={styles.segment}>
              {[
                { value: "calendar", label: "カレンダー", Icon: IcoCalendar },
                { value: "list",     label: "リスト",     Icon: IcoList },
              ].map(m => (
                <button key={m.value} type="button"
                  className={cx(styles.segBtn, pageMode === m.value && styles.segBtnNavy)}
                  onClick={() => setPageMode(m.value)}>
                  <m.Icon />{m.label}
                </button>
              ))}
            </div>

            <div className={styles.headActions}>
              <button type="button" className={styles.excelBtn}
                onClick={pageMode === "calendar" ? handleReport : handleListExport}
                disabled={pageMode === "calendar"
                  ? (loading || reportLoading)
                  : (!listRange.from || !listRange.to || reportLoading || listSessions.length === 0)}>
                <IcoDownload />{reportLoading ? "..." : "Excel"}
              </button>
              <span className={styles.headSep} />
              <button type="button" className={styles.iconBtn} data-tip="お知らせ（準備中）" aria-label="お知らせ" disabled>
                <IcoBell />
              </button>
              <button type="button" className={styles.iconBtn} data-tip="設定" aria-label="設定" onClick={() => onNavigate("SETTINGS")}>
                <IcoGear />
              </button>
              <button type="button" className={styles.iconBtn} data-tip={`${getName()}｜希望シフト`} aria-label="希望シフト" onClick={() => onNavigate("PREFS")}>
                <IcoUser />
              </button>
              <button type="button" className={styles.iconBtn} data-tip="ログアウト" aria-label="ログアウト" onClick={onLogout}>
                <IcoLogout />
              </button>
            </div>
          </div>

          {pageMode === "calendar" && (
          <>
          {/* ══ Шапка, строка 2: период + фильтры ══ */}
          <div className={styles.filterRow}>
            {/* Период */}
            <div className={styles.periodNav}>
              {viewMode !== "period" && (
                <button type="button" className={styles.navBtn} onClick={() => shiftPeriod(-1)} aria-label="前へ"><IcoPrev /></button>
              )}

              {viewMode === "month" && (
                <>
                  <select className={styles.monthSelect}
                    value={ym.split("-")[0]}
                    onChange={e => setYm(`${e.target.value}-${ym.split("-")[1]}`)}>
                    {yearChoices.map(y => <option key={y} value={y}>{y}年</option>)}
                  </select>
                  <select className={styles.monthSelect}
                    value={ym.split("-")[1]}
                    onChange={e => setYm(`${ym.split("-")[0]}-${e.target.value}`)}>
                    {MONTHS_JA.map((label, i) => (
                      <option key={i} value={String(i+1).padStart(2,"0")}>{label}</option>
                    ))}
                  </select>
                </>
              )}

              {viewMode === "week" && (
                <select className={styles.monthSelect} value={selectedWeek}
                  onChange={e => setSelectedWeek(e.target.value)}>
                  {!weekOptions.some(w => w.weekStart === selectedWeek) && (
                    <option value={selectedWeek}>
                      {selectedWeek.slice(5).replace("-","/")} 〜 {addDays(selectedWeek, 6).slice(5).replace("-","/")}
                    </option>
                  )}
                  {weekOptions.map(w => (
                    <option key={w.weekStart} value={w.weekStart}>
                      {w.weekStart.slice(5).replace("-","/")} 〜 {w.weekEnd.slice(5).replace("-","/")}
                    </option>
                  ))}
                </select>
              )}

              {viewMode === "period" && (
                <div className={styles.periodInputs}>
                  <input type="date" value={periodFrom}
                    className={cx(styles.dateInput, periodWarn && styles.dateInputWarn)}
                    onChange={e => setPeriodFrom(e.target.value)} />
                  <span className={styles.tilde}>〜</span>
                  <input type="date" value={periodTo} min={periodFrom || undefined}
                    className={cx(styles.dateInput, periodWarn && styles.dateInputWarn)}
                    onChange={e => setPeriodTo(e.target.value)} />
                  {periodFrom && periodTo && (
                    <span className={cx(styles.periodDays, !periodOk && styles.periodDaysWarn)}>{pDays}日</span>
                  )}
                </div>
              )}

              {viewMode !== "period" && (
                <button type="button" className={styles.navBtn} onClick={() => shiftPeriod(1)} aria-label="次へ"><IcoNext /></button>
              )}
            </div>

            <div className={styles.segment}>
              {VIEW_MODES.map(m => (
                <button key={m.value} type="button"
                  className={cx(styles.segBtn, styles.segBtnSm, viewMode === m.value && styles.segBtnGreen)}
                  onClick={() => setViewMode(m.value)}>
                  {m.label}
                </button>
              ))}
            </div>

            {/* Поиск */}
            <label className={styles.search}>
              <IcoSearch />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="氏名で検索..."
              />
              {/* ✕ — очистить поиск (место зарезервировано, поле не «прыгает») */}
              <button type="button"
                className={cx(styles.searchClear, !searchQuery && styles.searchClearHidden)}
                onClick={e => { e.preventDefault(); setSearchQuery(""); }}
                tabIndex={searchQuery ? 0 : -1}
                aria-label="検索をクリア">
                <IcoClear />
              </button>
            </label>

            {/* Фильтры */}
            {allDepartmentItems.length > 0 && (
              <CheckDropdown
                label="部署"
                items={allDepartmentItems}
                visibleSet={visibleDepartments}
                onToggle={handleDeptToggle}
                onToggleAll={handleDeptToggleAll}
              />
            )}

            {positionOptions.length > 0 && (
              <CheckDropdown
                label="職種・役職"
                items={positionOptions.map(p => ({ value: p, label: p }))}
                visibleSet={visiblePositions}
                onToggle={handlePosToggle}
                onToggleAll={handlePosToggleAll}
              />
            )}

            <DropdownShell label="状態" filtered={statusFiltered} width={240}>
              <CheckGroup title="状態（色）" items={COLOR_FILTER_ITEMS}
                set={visibleColors} onToggle={handleColorToggle} onToggleAll={handleColorToggleAll} />
              <div className={styles.wpDropdownDivider} />
              <CheckGroup title="出勤状況" items={STATUS_FILTER_ITEMS}
                set={visibleStatuses} onToggle={handleStatusToggle} onToggleAll={handleStatusToggleAll} />
            </DropdownShell>

            {/* На широком экране — отдельными кнопками */}
            <DropdownShell label="表示列" filtered={colsFiltered} width={180} className={styles.wideOnly}>
              <CheckGroup items={COL_ITEMS} set={colSet} onToggle={toggleCol} onToggleAll={toggleAllCols} />
            </DropdownShell>
            <DropdownShell label="表示行" filtered={rowsFiltered} width={180} className={styles.wideOnly}>
              <CheckGroup items={ROW_ITEMS} set={visibleRows}
                onToggle={handleRowToggle} onToggleAll={handleRowToggleAll} hideAll />
            </DropdownShell>
            <DropdownShell label="並び替え" filtered={sortChanged} width={200} className={styles.wideOnly}>
              <SortList sortConfig={sortConfig} setSortConfig={setSortConfig} />
            </DropdownShell>

            {/* На узком экране — всё в «その他» */}
            <DropdownShell label="その他" filtered={sortChanged || colsFiltered || rowsFiltered} width={220} className={styles.narrowOnly}>
              <CheckGroup title="表示列" items={COL_ITEMS} set={colSet} onToggle={toggleCol} onToggleAll={toggleAllCols} />
              <div className={styles.wpDropdownDivider} />
              <CheckGroup title="表示行" items={ROW_ITEMS} set={visibleRows}
                onToggle={handleRowToggle} onToggleAll={handleRowToggleAll} hideAll />
              <div className={styles.wpDropdownDivider} />
              <SortList sortConfig={sortConfig} setSortConfig={setSortConfig} />
            </DropdownShell>

            <label className={styles.check}>
              <input type="checkbox" checked={showColors} onChange={e => setShowColors(e.target.checked)} />
              色分け表示
            </label>

            {/* リセット — сразу за фильтрами, не в правом углу */}
            {isFiltered && (
              <button type="button" className={styles.resetBtn} onClick={handleReset}>リセット</button>
            )}
          </div>

          {viewMode === "period" && periodWarn && (
            <div className={styles.warnBar}>⚠️ {periodWarn}</div>
          )}
          {err && <div className={styles.errBar}>{err}</div>}

          {/* ══ Таблица ══ */}
          {loading ? (
            <div className={styles.loading}>読み込み中...</div>
          ) : displayDates.length === 0 ? (
            <div className={styles.loading} style={{ color: "#94a3b8" }}>
              {viewMode === "period" ? "期間を正しく設定してください（7〜35日）" : "データがありません"}
            </div>
          ) : (
            <div className={styles.tableScroll}>
              <table className={styles.table} style={colVisibility.number ? undefined : { "--w-no": "0px" }}>
                <thead>
                  <tr>
                    {colVisibility.number && <th className={cx(styles.th, styles.thNo, styles.stickyNo)}>№</th>}
                    <th className={cx(styles.th, styles.thName, styles.stickyName)}>
                      <span className={styles.thNameMain}>氏名</span>
                      {(colVisibility.position || colVisibility.department) && (
                        <span className={styles.thNameSub}>
                          {colVisibility.position && <span className={styles.thSubPos}>職種・役職</span>}
                          {colVisibility.position && colVisibility.department && " / "}
                          {colVisibility.department && <span className={styles.thSubDept}>部署</span>}
                        </span>
                      )}
                    </th>
                    <th className={cx(styles.th, styles.thLabels, styles.stickyLabels)} />
                    {displayDates.map(date => {
                      const wd = new Date(date).getDay();
                      const d  = parseInt(date.slice(8), 10);
                      const isToday = date === todayStr;
                      return (
                        <th key={date} className={cx(
                          styles.th, styles.thDay,
                          wd === 6 && styles.colSat, wd === 0 && styles.colSun,
                          wd === 1 && styles.colMon,
                          isToday && styles.colToday, isToday && styles.thToday,
                        )}>
                          {isToday && <span className={styles.todayBadge}>今日</span>}
                          <span className={styles.thNum}>{d}</span>
                          <span className={styles.thWd}>{WD_JA[wd]}</span>
                        </th>
                      );
                    })}
                    {colVisibility.off && (
                      <th className={cx(styles.th, styles.thOff, styles.stickyOff)}>
                        <span className={styles.thNum}>公休</span>
                        <span className={styles.thWd}>日数</span>
                      </th>
                    )}
                    <th className={cx(styles.th, styles.thTotal, styles.stickyTotal, colVisibility.off && styles.stickyTotalNoShadow)}>
                      <span className={styles.thNum}>合計</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStaffByStatus.length === 0 ? (
                    <tr>
                      <td colSpan={displayDates.length + (colVisibility.number ? 4 : 3) + (colVisibility.off ? 1 : 0)} className={styles.empty}>
                        {staff.length === 0 ? "スタッフが登録されていません" : "該当するスタッフが見つかりません"}
                      </td>
                    </tr>
                  ) : (
                    filteredStaffByStatus.map(s => {
                      const sessionRows = maxSessionsForStaff(s.id);
                      const hasBlocks   = sessionRowKeys.length > 0;
                      return (
                      <tr key={s.id} className={styles.row} data-staff={s.id}>
                        {colVisibility.number && <td className={cx(styles.td, styles.tdNo, styles.stickyNo)}>{s.sortOrder ?? "—"}</td>}

                        <td className={cx(styles.td, styles.tdName, styles.stickyName)}>
                          <div className={styles.staffName}>{s.fullName}</div>
                          {colVisibility.position && positions[s.id] && <div className={styles.staffPos}>{positions[s.id]}</div>}
                          {colVisibility.department && (staffDepts[s.id] || []).length > 0 && (
                            <div className={styles.staffDept}>{(staffDepts[s.id] || []).join("・")}</div>
                          )}
                        </td>

                        {/* Подписи строк */}
                        <td className={cx(styles.td, styles.tdLabels, styles.stickyLabels)}>
                          {hasBlocks && Array.from({ length: sessionRows }, (_, si) => (
                            <div key={si} className={cx(styles.block, si < sessionRows - 1 && styles.blockSep)}>
                              {sessionRowKeys.map(key => (
                                <div key={key} className={cx(styles.line, styles.lineLabel)}>{ROW_LABEL[key]}</div>
                              ))}
                            </div>
                          ))}
                          {showOtRow && (
                            <div className={cx(styles.otLine, hasBlocks && styles.noteLineSep, styles.lineLabel)}>残業</div>
                          )}
                          {showNoteRow && (
                            <div className={cx(styles.noteLine, (hasBlocks || showOtRow) && styles.noteLineSep, styles.lineLabel)}>状況</div>
                          )}
                        </td>

                        {displayDates.map(date => {
                          const wd          = new Date(date).getDay();
                          const dayRecs     = getRecordsForDay(s.id, date);
                          const shift       = shiftMap[`${s.id}_${date}`];
                          const daySessions = getSessionsForDay(s.id, date);
                          const hasShift    = !!shift;
                          const hasPunch    = daySessions.length > 0;
                          const matched     = matchSessionsToSlots(daySessions, shift?.slots || []);
                          const isToday     = date === todayStr;

                          let stateCls = null;
                          if (showColors && hasShift && !hasPunch) stateCls = styles.cellPlanned;
                          // пришёл без смены — фон дня белый (серую заливку убрали, как в Excel)

                          return (
                            <td key={date}
                              className={cx(
                                styles.td, styles.tdDay,
                                wd === 6 && styles.colSat, wd === 0 && styles.colSun, wd === 1 && styles.colMon,
                                isToday && styles.colToday,
                                stateCls,
                                (dayRecs.length > 0 || hasShift) && styles.tdClickable,
                              )}
                              onClick={() => {
                                if (dayRecs.length > 0 || hasShift) {
                                  setDetailPopup({ userId: s.id, userName: s.fullName, date, dayRecords: dayRecs });
                                }
                              }}
                            >
                              {hasBlocks && Array.from({ length: sessionRows }, (_, si) => {
                                const pair       = matched[si];
                                const session    = pair?.session || null;
                                const slot       = pair?.slot || null;
                                const info       = session ? computeSessionOfficial(session, slot, date, breakRules) : null;
                                const outNextDay = session?.clockOut && isNextDayJst(session.clockOut, date);
                                // 表示用: 実際の打刻を30分単位で丸めた値（出勤は切り上げ、退勤は切り下げ）— リストと同じロジック
                                const displayIn  = session?.clockIn  ? roundUpHalfHour(session.clockIn)   : null;
                                const displayOut = session?.clockOut ? roundDownHalfHour(session.clockOut) : null;
                                // 拘束/休憩/実働 — リストと同じ計算（丸めた実打刻ベース）
                                const grossMin = session ? rawActualGrossMinutes(session) : null;
                                const rawBrk   = session ? rawBreakMinutes(session) : null;
                                const brkMin   = session ? (rawBrk !== null ? rawBrk : (info?.officialBreakMinutes ?? 0)) : null;
                                const netMin   = grossMin !== null ? Math.max(grossMin - brkMin, 0) : null;

                                const cells = {
                                  in: {
                                    bg: showColors ? info?.inColor : null,
                                    content: <span className={cx(styles.time, !displayIn && styles.muted)}>{displayIn ? fmtTime(displayIn) : "--:--"}</span>,
                                  },
                                  out: {
                                    bg: showColors ? info?.outColor : null,
                                    content: (
                                      <>
                                        <span className={cx(styles.time, !displayOut && styles.muted, outNextDay && styles.nextDayText)}>
                                          {displayOut ? fmtTime(displayOut) : "--:--"}
                                        </span>
                                        {outNextDay && <span className={styles.nextDayBadge}>翌日</span>}
                                      </>
                                    ),
                                  },
                                  gross: {
                                    bg: null,
                                    content: <span className={cx(styles.dur, !session && styles.muted)}>{!session ? "--:--" : (grossMin === null ? "―" : fmtHM(grossMin))}</span>,
                                  },
                                  break: {
                                    bg: showColors && session ? breakColor(brkMin) : null,
                                    content: <span className={cx(styles.dur, styles.durBreak, !session && styles.muted)}>{session ? fmtHM(brkMin) : "--:--"}</span>,
                                  },
                                  work: {
                                    bg: null,
                                    content: <span className={cx(styles.work, !session && styles.muted)}>{!session ? "--:--" : (netMin === null ? "―" : fmtHM(netMin))}</span>,
                                  },
                                };

                                return (
                                  <div key={si} className={cx(styles.block, si < sessionRows - 1 && styles.blockSep)}>
                                    {outNextDay && <div className={styles.nextDayStripe} />}
                                    {sessionRowKeys.map(key => (
                                      <div key={key} className={styles.line}>
                                        <div className={cx(styles.pill, cells[key].bg && styles.pillColored)}
                                          style={cells[key].bg ? { background: cells[key].bg } : undefined}>
                                          {cells[key].content}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                );
                              })}

                              {/* 残業 — по дню: 実働 за день − 所定労働時間（設定） */}
                              {showOtRow && (() => {
                                const ot = calcDayOvertimeMinutes(s.id, date);
                                return (
                                  <div className={cx(styles.otLine, hasBlocks && styles.noteLineSep)}>
                                    {ot === null
                                      ? <span className={cx(styles.dur, styles.muted)}>--:--</span>
                                      : ot > 0
                                        ? <span className={styles.ot}>{fmtHM(ot)}</span>
                                        : <span className={cx(styles.dur, styles.otZero)}>―</span>}
                                  </div>
                                );
                              })()}

                              {/* 状況 — 勤務状況リストから選択（1日1つ） */}
                              {showNoteRow && (() => {
                                const note  = notesMap[`${s.id}_${date}`];
                                // «живой» пункт: существует в справочнике и название совпадает с сохранённым
                                const known = !!note && note.statusId != null &&
                                  attStatuses.some(st => st.id === note.statusId && st.name === note.label);
                                const value = !note ? "" : (known ? String(note.statusId) : "__keep");
                                return (
                                  <div
                                    onClick={e => e.stopPropagation()}
                                    className={cx(styles.noteLine, (hasBlocks || showOtRow) && styles.noteLineSep)}
                                  >
                                    <select
                                      value={value}
                                      onChange={e => handleNoteChange(s.id, date, e.target.value)}
                                      className={cx(styles.noteSelect, note && styles.noteSelectOn)}
                                    >
                                      <option value="">—</option>
                                      {note && !known && <option value="__keep">{note.label}</option>}
                                      {attStatuses.map(st => (
                                        <option key={st.id} value={st.id}>{st.name}</option>
                                      ))}
                                    </select>
                                  </div>
                                );
                              })()}
                            </td>
                          );
                        })}

                        {/* 公休 — дни без смены в シフト管理 */}
                        {colVisibility.off && (
                          <td className={cx(styles.td, styles.tdOff, styles.stickyOff)}>
                            <span className={styles.offNum}>{countOffDays(s.id)}</span>
                            <span className={styles.offUnit}>日</span>
                          </td>
                        )}

                        {/* 合計 — сумма каждой строки напротив неё (出勤/退勤/状況 — пусто) */}
                        <td className={cx(styles.td, styles.tdTotal, styles.stickyTotal, colVisibility.off && styles.stickyTotalNoShadow)}>
                          {(() => {
                            const t  = calcPeriodTotals(s.id);
                            const ot = showOtRow ? calcOvertimeTotalMinutes(s.id) : null;
                            const totalCell = {
                              gross: <span className={styles.dur}>{fmtHM(t.gross)}</span>,
                              break: <span className={cx(styles.dur, styles.durBreak)}>{fmtHM(t.break)}</span>,
                              work:  <span className={styles.work}>{fmtHM(t.work)}</span>,
                            };
                            return (<>
                              {hasBlocks && Array.from({ length: sessionRows }, (_, si) => (
                                <div key={si} className={cx(styles.block, si < sessionRows - 1 && styles.blockSep)}>
                                  {sessionRowKeys.map(key => (
                                    <div key={key} className={styles.line}>{si === 0 ? (totalCell[key] || null) : null}</div>
                                  ))}
                                </div>
                              ))}
                              {showOtRow && (
                                <div className={cx(styles.otLine, hasBlocks && styles.noteLineSep)}>
                                  {ot === null
                                    ? <span className={cx(styles.dur, styles.muted)}>--:--</span>
                                    : ot > 0
                                      ? <span className={styles.ot}>{fmtHM(ot)}</span>
                                      : <span className={cx(styles.dur, styles.otZero)}>―</span>}
                                </div>
                              )}
                              {showNoteRow && (
                                <div className={cx(styles.noteLine, (hasBlocks || showOtRow) && styles.noteLineSep)} />
                              )}
                            </>);
                          })()}
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* ══ Легенда ══ */}
          <div className={styles.legend}>
            {[
              ...(showColors ? [
                { dot: "#5aa9e6", halo: "#ddeffc", label: "時間通り・シフト予定あり" },
                { dot: "#ef6b6b", halo: "#fee2e2", label: "遅刻（出勤）" },
                { dot: "#f2c94c", halo: "#fef9c3", label: "早退（退勤）" },
                { dot: "#ffffff", halo: "#e2e8f0", label: "シフトなし・出勤あり" },
              ] : []),
              { dot: "#1a8a5f", halo: "#eefaf4", label: "今日" },
              { dot: "#7c3aed", halo: "#ede9fe", label: "翌日退勤" },
            ].map(({ dot, halo, label }) => (
              <span key={label} className={styles.legendItem}>
                <span className={styles.legendDot} style={{ background: dot, boxShadow: `0 0 0 4px ${halo}` }} />{label}
              </span>
            ))}
            {showColors && (
              <span className={styles.legendBreak}>
                <span className={styles.legendBreakTitle}>休憩</span>
                {[...BREAK_COLORS, { bg: BREAK_COLOR_OTHER, label: "その他" }].map(b => (
                  <span key={b.label} className={styles.legendItem}>
                    <span className={styles.legendSwatch} style={{ background: b.bg }} />{b.label}
                  </span>
                ))}
              </span>
            )}
            <div className={styles.legendRight}>
              <label className={styles.check}>
                <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />
                非アクティブを表示
              </label>
              {!loading && staff.length > 0 && (
                <span className={styles.countText}>
                  表示中 <b>{filteredStaffByStatus.length}</b> / {staff.length} 人
                </span>
              )}
            </div>
          </div>
          </>
          )}
        {pageMode === "list" && (
          <>
          {/* ══ Строка инструментов (リスト) — вне скруглённого блока ══ */}
          <div className={styles.filterRow}>
            <div className={styles.periodNav}>
              {listMode !== "period" && (
                <button type="button" className={styles.navBtn} onClick={() => shiftListPeriod(-1)} aria-label="前へ"><IcoPrev /></button>
              )}

              {listMode === "day" && (
                <input type="date" value={listDay} className={styles.dateInput}
                  onChange={e => setListDay(e.target.value)} />
              )}

              {listMode === "month" && (
                <>
                  <select className={styles.monthSelect}
                    value={listYm.split("-")[0]}
                    onChange={e => setListYm(`${e.target.value}-${listYm.split("-")[1]}`)}>
                    {listYearChoices.map(y => <option key={y} value={y}>{y}年</option>)}
                  </select>
                  <select className={styles.monthSelect}
                    value={listYm.split("-")[1]}
                    onChange={e => setListYm(`${listYm.split("-")[0]}-${e.target.value}`)}>
                    {MONTHS_JA.map((label, i) => (
                      <option key={i} value={String(i+1).padStart(2,"0")}>{label}</option>
                    ))}
                  </select>
                </>
              )}

              {listMode === "week" && (
                <select className={styles.monthSelect} value={listWeek}
                  onChange={e => setListWeek(e.target.value)}>
                  {!listWeekOptions.some(w => w.weekStart === listWeek) && (
                    <option value={listWeek}>
                      {listWeek.slice(5).replace("-","/")} 〜 {addDays(listWeek, 6).slice(5).replace("-","/")}
                    </option>
                  )}
                  {listWeekOptions.map(w => (
                    <option key={w.weekStart} value={w.weekStart}>
                      {w.weekStart.slice(5).replace("-","/")} 〜 {w.weekEnd.slice(5).replace("-","/")}
                    </option>
                  ))}
                </select>
              )}

              {listMode === "period" && (
                <div className={styles.periodInputs}>
                  <input type="date" value={listPeriodFrom}
                    className={cx(styles.dateInput, listPWarn && styles.dateInputWarn)}
                    onChange={e => setListPeriodFrom(e.target.value)} />
                  <span className={styles.tilde}>〜</span>
                  <input type="date" value={listPeriodTo} min={listPeriodFrom || undefined}
                    className={cx(styles.dateInput, listPWarn && styles.dateInputWarn)}
                    onChange={e => setListPeriodTo(e.target.value)} />
                  {listPeriodFrom && listPeriodTo && (
                    <span className={cx(styles.periodDays, !listPOk && styles.periodDaysWarn)}>
                      {listPDays}日{listPWarn ? `（${listPWarn}）` : ""}
                    </span>
                  )}
                </div>
              )}

              {listMode !== "period" && (
                <button type="button" className={styles.navBtn} onClick={() => shiftListPeriod(1)} aria-label="次へ"><IcoNext /></button>
              )}
            </div>

            <div className={styles.segment}>
              {LIST_VIEW_MODES.map(m => (
                <button key={m.value} type="button"
                  className={cx(styles.segBtn, styles.segBtnSm, listMode === m.value && styles.segBtnGreen)}
                  onClick={() => setListMode(m.value)}>
                  {m.label}
                </button>
              ))}
            </div>

            {staff.length > 0 && (
              <CheckDropdown
                label="申請者"
                items={staff
                  .slice()
                  .sort((a, b) => (a.fullName || "").localeCompare(b.fullName || "", "ja"))
                  .map(s => ({ value: s.id, label: s.fullName }))}
                visibleSet={listSelectedStaff}
                onToggle={handleListStaffToggle}
                onToggleAll={handleListStaffToggleAll}
                panelWidth={250}
                panelHeight={500}
                searchable
              />
            )}

            <CheckDropdown
              label="表示列"
              items={LIST_COLUMNS}
              visibleSet={visibleListCols}
              onToggle={handleListColToggle}
              onToggleAll={handleListColToggleAll}
            />

            <button type="button" className={styles.showBtn}
              onClick={loadListData}
              disabled={!listRange.from || !listRange.to || listLoading}>
              <IcoSearch />
              {listLoading ? "読み込み中..." : "表示"}
            </button>

            {listSearched && !listLoading && listSessions.length > 0 && (
              <div className={styles.filterRight}>
                <span className={styles.countText}>全 <b>{listSessions.length}</b> 件</span>
              </div>
            )}
          </div>

          <div className={styles.listBody}>

            {listErr && (
              <div style={{ padding: "10px 14px", background: "#fee2e2", color: "#dc2626", fontSize: 13, borderRadius: 8, marginBottom: 12 }}>
                {listErr}
              </div>
            )}

              {!listRange.from || !listRange.to ? (
              <div className={styles.loading} style={{ color: "#999" }}>
                {listMode === "period" ? "期間を正しく設定してください（1〜90日）" : "期間を選択してください"}
              </div>
            ) : listLoading ? (
              <div className={styles.loading}>読み込み中...</div>
            ) : !listSearched ? (
              <div className={styles.loading} style={{ color: "#999" }}>「表示」を押してください</div>
            ) : listSessions.length === 0 ? (
              <div className={styles.loading} style={{ color: "#999" }}>該当するデータがありません</div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                      <tr style={{ background: "#f0f4ff" }}>
                        {renderListTh("userName", "申請者")}
                        {LIST_COLUMNS.filter(c => visibleListCols.has(c.key)).map(c => (
                          SORTABLE_LIST_KEYS.has(c.key)
                            ? renderListTh(c.key, c.label)
                            : (
                              <th key={c.key} style={{ padding: "10px 14px", textAlign: "left", borderBottom: "2px solid #dbe4f5", color: "#334155", fontWeight: 700, whiteSpace: "nowrap" }}>
                                {c.label}
                              </th>
                            )
                        ))}
                      </tr>
                    </thead>
                  <tbody>
                  {listPagedSessions.map((s, i) => {
                      const cellStyle = { padding: "8px 14px", whiteSpace: "nowrap" };
                      const inOvertimeMin  = calcInOvertimeMinutes(s, s.slot, s.workDate);
                      const outOvertimeMin = calcOutOvertimeMinutes(s, s.slot, s.workDate);
                      const overtimeMin    = calcTotalOvertimeMinutes(inOvertimeMin, outOvertimeMin);
                      const fixedOtMin     = calcFixedOvertimeMinutes(s);
                      const renderCell = (key) => {
                        switch (key) {
                          case "scheduledInDate":
                            return s.slot ? fmtDateWithWd(s.workDate) : "―";
                          case "scheduledIn":
                            return s.slot ? formatShiftTime(s.slot.startTime) : "―";
                          case "actualInDate":
                            return s.clockIn ? fmtDateWithWd(jstDateStr(s.clockIn)) : "―";
                          case "actualIn":
                            return fmtTimeOnly(s.clockIn);
                          case "actualInRounded":
                            return s.clockIn ? fmtTimeOnly(roundUpHalfHour(s.clockIn)) : "―";
                          case "inOvertimeTime":
                            return fmtOvertimeMinutesPlain(inOvertimeMin);
                          case "scheduledOutDate": {
                            const ds = scheduledOutDateStr(s.workDate, s.slot);
                            return ds ? fmtDateWithWd(ds) : "―";
                          }
                          case "scheduledOut":
                            return s.slot ? formatShiftTime(s.slot.endTime) : "―";
                          case "actualOutDate":
                            return s.clockOut ? fmtDateWithWd(jstDateStr(s.clockOut)) : "―";
                          case "actualOut":
                            return fmtTimeOnly(s.clockOut);
                          case "actualOutRounded":
                            return s.clockOut ? fmtTimeOnly(roundDownHalfHour(s.clockOut)) : "―";
                          case "outOvertimeTime":
                            return fmtOvertimeMinutesPlain(outOvertimeMin);
                          case "breakStart":
                            return s.breakStart ? fmtTimeOnly(s.breakStart) : "―";
                          case "breakEnd":
                            return s.breakEnd ? fmtTimeOnly(s.breakEnd) : "―";
                          case "scheduledBreak":
                            return s.slot ? fmtWorkMinutes(plannedSlotBreakMinutes(s.slot, breakRules)) : "―";
                          case "actualBreakTime": {
                            const raw = rawBreakMinutes(s);
                            return fmtWorkMinutes(raw !== null ? raw : (s.info?.officialBreakMinutes ?? null));
                          }
                          case "actualWorkTime":
                            return fmtWorkMinutes(rawActualGrossMinutes(s));
                          case "workTime":
                            return fmtWorkMinutes(rawActualWorkedMinutes(s));
                          case "overtimeTime":
                            return fmtOvertimeMinutes(overtimeMin);
                          case "fixedOvertime":
                            return fixedOtMin === null ? "―" : fixedOtMin > 0 ? fmtWorkMinutes(fixedOtMin) : "-";
                          case "shiftPlan":
                            return s.slot ? `${formatShiftTime(s.slot.startTime)}〜${formatShiftTime(s.slot.endTime)}` : "―";
                          default:
                            return "";
                        }
                      };
                      return (
                        <tr key={`${s.userId}_${s.workDate}_${s.clockIn}`}
                          style={{ background: i % 2 === 1 ? "#f8fafc" : "#fff", borderBottom: "1px solid #f1f5f9" }}>
                          <td style={cellStyle}>👤 {s.userName}</td>
                          {LIST_COLUMNS.filter(c => visibleListCols.has(c.key)).map(c => (
                            <td key={c.key} style={{
                              ...cellStyle,
                              fontFamily: ["actualIn","actualOut","breakStart","breakEnd","scheduledIn","scheduledOut","actualInRounded","actualOutRounded"].includes(c.key) ? "monospace" : undefined,
                              color:
                                c.key === "overtimeTime"     ? overtimeColorFor(overtimeMin)
                                : c.key === "fixedOvertime"   ? (fixedOtMin > 0 ? "#dc2626" : "#94a3b8")
                                : c.key === "inOvertimeTime"  ? overtimeColorFor(inOvertimeMin)
                                : c.key === "outOvertimeTime" ? overtimeColorFor(outOvertimeMin)
                                : ["actualInDate", "actualIn", "actualInRounded", "actualOutDate", "actualOut", "actualOutRounded", "actualBreakTime", "workTime", "actualWorkTime"].includes(c.key)
                                  ? "rgb(0, 155, 240)"
                                  : "rgb(137, 137, 137)",
                              fontWeight: ["workTime", "overtimeTime", "fixedOvertime"].includes(c.key) ? 700 : undefined,
                            }}>
                              {renderCell(c.key)}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {listSearched && !listLoading && listSessions.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 12, flexWrap: "wrap", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 13, color: "#64748b" }}>表示件数：</span>
                  <select
                    value={listPageSize}
                    onChange={e => setListPageSize(Number(e.target.value))}
                    style={{ padding: "5px 8px", fontSize: 13, border: "1px solid #ccc", borderRadius: 6 }}
                  >
                    {[10, 20, 30, 50].map(n => <option key={n} value={n}>{n}件</option>)}
                  </select>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <button type="button" onClick={() => setListPage(1)}
                    disabled={listPageClamped === 1}
                    style={pagerBtnStyle(listPageClamped === 1)}>
                    ≪
                  </button>
                  <button type="button" onClick={() => setListPage(p => Math.max(1, p - 1))}
                    disabled={listPageClamped === 1}
                    style={pagerBtnStyle(listPageClamped === 1)}>
                    ＜
                  </button>
                  <span style={{ fontSize: 13, color: "#334155", padding: "0 8px", whiteSpace: "nowrap" }}>
                    {listPageClamped} / {listTotalPages} ページ
                  </span>
                  <button type="button" onClick={() => setListPage(p => Math.min(listTotalPages, p + 1))}
                    disabled={listPageClamped === listTotalPages}
                    style={pagerBtnStyle(listPageClamped === listTotalPages)}>
                    ＞
                  </button>
                  <button type="button" onClick={() => setListPage(listTotalPages)}
                    disabled={listPageClamped === listTotalPages}
                    style={pagerBtnStyle(listPageClamped === listTotalPages)}>
                    ≫
                  </button>
                </div>
              </div>
            )}
          </div>
          </>
        )}
        </div>
      </div>

      {/* ── Окно 打刻 за день: просмотр ⇄ редактирование ── */}
      {detailPopup && createPortal(
        <div className={styles.dpOverlay}
          onMouseDown={e => { if (e.target === e.currentTarget && !editRecord) closeDetail(); }}>
          <div className={styles.dpModal} role="dialog" aria-modal="true"
            aria-label={editRecord ? "打刻の編集" : "打刻の詳細"}>

            {/* Шапка */}
            <div className={styles.dpHead}>
              <span className={cx(styles.dpHeadIcon, editRecord && styles.dpHeadIconEdit)}>
                {editRecord ? <IcoEdit /> : <IcoCalendar />}
              </span>
              <div className={styles.dpHeadText}>
                {editRecord && <div className={styles.dpHeadTitle}>編集</div>}
                <div className={editRecord ? styles.dpHeadSub : styles.dpHeadDate}>{fmtJpDate(detailPopup.date)}</div>
              </div>
              <button type="button" className={styles.dpClose} onClick={closeDetail} aria-label="閉じる"><IcoClear /></button>
            </div>

            {/* Сотрудник + плановая смена */}
            <div className={styles.dpStaff}>
              <div className={styles.dpStaffName}>{detailPopup.userName}</div>
              {positions[detailPopup.userId] && <div className={styles.dpStaffPos}>{positions[detailPopup.userId]}</div>}
              {!editRecord && (() => {
                const shift = shiftMap[`${detailPopup.userId}_${detailPopup.date}`];
                if (!shift) return null;
                const places = [...new Set(shift.slots.map(sl => sl.workplace).filter(Boolean))];
                return (
                  <button type="button" className={styles.dpShift}
                    onClick={() => goToShiftDay(detailPopup.userId, detailPopup.date)}
                    title="シフト管理でこの日を開く">
                    <IcoCalendar />
                    <span className={styles.dpShiftLabel}>シフト予定</span>
                    <b>{shift.startTime?.slice(0, 5)}〜{shift.endTime?.slice(0, 5)}</b>
                    {places.length > 0 && <span className={styles.dpShiftPlace}>· {places.join("、")}</span>}
                    <IcoNext />
                  </button>
                );
              })()}
            </div>

            {!editRecord ? (
              <>
                {/* ── Просмотр ── */}
                <div className={styles.dpBody}>
                  {detailPopup.dayRecords.length === 0 && (
                    <div className={styles.dpEmpty}>打刻記録がありません</div>
                  )}
                  {(() => {
                    // Группируем по фактической дате записи (ночная смена → запись на следующий день)
                    const groups = [];
                    for (const r of detailPopup.dayRecords) {
                      const d = jstDateStr(r.recordedAt);
                      if (!groups.length || groups[groups.length - 1].date !== d) groups.push({ date: d, records: [] });
                      groups[groups.length - 1].records.push(r);
                    }
                    return groups.map((g, gi) => (
                      <div key={g.date || gi} className={styles.dpGroup}>
                        {(g.date !== detailPopup.date || gi > 0) && (
                          <div className={styles.dpGroupDate}>{fmtJpDate(g.date)}{g.date > detailPopup.date && "（翌日）"}</div>
                        )}
                        {g.records.map(r => (
                          <div key={r.id} className={styles.dpCard}>
                            <div className={styles.dpCardTop}>
                              <span className={cx(styles.dpType, styles[TYPE_CLASS[r.recordType]])}>
                                <IcoClock />{getTypeLabel(r.recordType)}
                              </span>
                              {r.edited && <span className={styles.dpEdited}>編集済み</span>}
                              <span className={styles.dpTime}>{fmtTime(r.recordedAt)}</span>
                            </div>
                            <div className={styles.dpCardBottom}>
                              {r.photoPath ? (
                                <img className={styles.dpPhoto} src={r.photoPath} alt=""
                                  onClick={() => setPhotoPopup(r.photoPath)} />
                              ) : (
                                <span className={styles.dpNoPhoto}>写真なし</span>
                              )}
                              <div className={styles.dpCardSide}>
                                {r.note && <div className={styles.dpNote}>{r.note}</div>}
                                <div className={styles.dpOps}>
                                  <button type="button" className={styles.dpOpBtn} title="編集" aria-label="編集"
                                    onClick={() => startEditRecord(r)}>
                                    <IcoEdit />
                                  </button>
                                  <button type="button" className={cx(styles.dpOpBtn, styles.dpOpDanger)} title="削除" aria-label="削除"
                                    onClick={() => { setDeleteErr(null); setConfirmDelete(r); }}>
                                    <IcoTrash />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ));
                  })()}
                </div>

                {deleteErr && <div className={styles.dpErr}>削除エラー: {deleteErr}</div>}

                <div className={styles.dpFoot}>
                  <button type="button" className={styles.dpBtnGhost} onClick={closeDetail}>閉じる</button>
                </div>
              </>
            ) : (
              <>
                {/* ── Редактирование ── */}
                <div className={cx(styles.dpBody, styles.dpForm)}>
                  <label className={styles.dpField}>
                    <span>種別</span>
                    <select className={styles.dpInput} value={editRecord.recordType}
                      onChange={e => setEditRecord({ ...editRecord, recordType: e.target.value })}>
                      <option value="CLOCK_IN">出勤</option>
                      <option value="CLOCK_OUT">退勤</option>
                      <option value="BREAK_START">休憩開始</option>
                      <option value="BREAK_END">休憩終了</option>
                    </select>
                  </label>
                  <div className={styles.dpRow2}>
                    <label className={styles.dpField}>
                      <span>日付</span>
                      <input type="date" className={styles.dpInput} value={editRecord.date}
                        onChange={e => setEditRecord({ ...editRecord, date: e.target.value })} />
                    </label>
                    <label className={styles.dpField}>
                      <span>時刻</span>
                      <input type="time" className={styles.dpInput} value={editRecord.time}
                        onChange={e => setEditRecord({ ...editRecord, time: e.target.value })} />
                    </label>
                  </div>
                  <label className={styles.dpField}>
                    <span>コメント</span>
                    <textarea className={cx(styles.dpInput, styles.dpTextarea)} value={editRecord.note}
                      placeholder="修正理由など"
                      onChange={e => setEditRecord({ ...editRecord, note: e.target.value })} />
                  </label>
                  {editErr && <div className={styles.dpFormErr}>{editErr}</div>}
                </div>

                <div className={styles.dpFoot}>
                  <button type="button" className={styles.dpBtnGhost}
                    onClick={() => { setEditRecord(null); setEditErr(null); }} disabled={editLoading}>
                    キャンセル
                  </button>
                  <button type="button" className={styles.dpBtnSave} onClick={handleEditSave}
                    disabled={editLoading || !editRecord.date || !editRecord.time}>
                    {editLoading ? "保存中..." : "保存"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* ── Подтверждение удаления 打刻 ── */}
      {confirmDelete && createPortal(
        <div className={styles.dlOverlay}
          onMouseDown={e => { if (e.target === e.currentTarget && deletingId == null) setConfirmDelete(null); }}>
          <div className={styles.dlModal} role="alertdialog" aria-modal="true" aria-label="打刻記録の削除">
            <span className={styles.dlIcon}><IcoTrash /></span>
            <div className={styles.dlTitle}>この打刻記録を削除しますか？</div>
            <div className={styles.dlItem}>
              <span className={styles.dlItemName}>{getTypeLabel(confirmDelete.recordType)}　{fmtTime(confirmDelete.recordedAt)}</span>
              <span className={styles.dlItemSub}>{detailPopup?.userName}・{fmtJpDate(jstDateStr(confirmDelete.recordedAt))}</span>
            </div>
            <div className={styles.dlWarn}>この操作は取り消せません。</div>
            <div className={styles.dlFoot}>
              <button type="button" className={styles.dpBtnGhost} onClick={() => setConfirmDelete(null)}
                disabled={deletingId != null}>キャンセル</button>
              <button type="button" className={styles.dlDelete} onClick={() => handleDeleteRecord(confirmDelete)}
                disabled={deletingId != null}>
                <IcoTrash />{deletingId != null ? "削除中..." : "削除する"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {photoPopup && (
        <div style={{
          position:"fixed", inset:0, zIndex:3000,
          background:"rgba(0,0,0,0.85)",
          display:"flex", alignItems:"center", justifyContent:"center",
        }}
          onClick={() => setPhotoPopup(null)}
        >
          <div style={{ position:"relative" }} onClick={e => e.stopPropagation()}>
            <img
              src={photoPopup}
              alt="photo"
              style={{
                maxWidth:"90vw", maxHeight:"90vh",
                borderRadius:12,
                boxShadow:"0 8px 40px rgba(0,0,0,0.5)",
              }}
            />
            <button
              onClick={() => setPhotoPopup(null)}
              style={{
                position:"absolute", top:-16, right:-16,
                width:32, height:32, borderRadius:"50%",
                background:"#fff", border:"none",
                fontSize:18, cursor:"pointer",
                display:"flex", alignItems:"center", justifyContent:"center",
                boxShadow:"0 2px 8px rgba(0,0,0,0.3)",
              }}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {reportLoading && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 3000,
          background: "rgba(0,0,0,0.45)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <div style={{
            background: "#fff", borderRadius: 16, padding: "36px 48px",
            boxShadow: "0 8px 32px rgba(0,0,0,0.22)",
            display: "flex", flexDirection: "column", alignItems: "center", gap: 20,
            minWidth: 260,
          }}>
            <div style={{
              width: 48, height: 48,
              border: "4px solid #E0E8F5",
              borderTop: "4px solid #2F5496",
              borderRadius: "50%",
              animation: "att-spin 0.8s linear infinite",
            }} />
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 15, fontWeight: "bold", color: "#1a1a1a", marginBottom: 6 }}>
                レポートを生成中...
              </div>
              <div style={{ fontSize: 13, color: "#666" }}>しばらくお待ちください</div>
            </div>
            <style>{`@keyframes att-spin { to { transform: rotate(360deg); } }`}</style>
          </div>
        </div>
      )}
      {alertMsg && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 2000,
          background: "rgba(0,0,0,0.3)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <div style={{
            background: "#fff", borderRadius: 12, padding: "28px 32px",
            boxShadow: "0 8px 32px rgba(0,0,0,0.18)",
            minWidth: 280, maxWidth: 360, textAlign: "center",
          }}>
            <div style={{ fontSize: 32, marginBottom: 12 }}>⚠️</div>
            <div style={{ fontSize: 14, color: "#333", marginBottom: 24, lineHeight: 1.6 }}>
              {alertMsg}
            </div>
            <button onClick={() => setAlertMsg(null)} style={{
              background: "#2F5496", color: "#fff", border: "none",
              borderRadius: 8, padding: "8px 28px", fontSize: 14, cursor: "pointer",
            }}>
              OK
            </button>
          </div>
        </div>
      )}
    </ManagerLayout>
  );
}

function getTypeLabel(type) {
  switch (type) {
    case "CLOCK_IN":    return "出勤";
    case "CLOCK_OUT":   return "退勤";
    case "BREAK_START": return "休憩開始";
    case "BREAK_END":   return "休憩終了";
    default:            return type;
  }
}
function getTypeColor(type) {
  switch (type) {
    case "CLOCK_IN":    return "#16a34a";
    case "CLOCK_OUT":   return "#dc2626";
    case "BREAK_START": return "#d97706";
    case "BREAK_END":   return "#2563eb";
    default:            return "#475569";
  }
}