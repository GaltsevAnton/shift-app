package com.shiftapp.reports;

import com.shiftapp.preferences.Preference;
import com.shiftapp.preferences.PreferenceRepository;
import com.shiftapp.preferences.ShiftSlot;
import com.shiftapp.kiosk.TimeRecord;
import com.shiftapp.kiosk.TimeRecordRepository;
import com.shiftapp.kiosk.TimeRecordType;
import com.shiftapp.settings.breakrule.BreakRule;
import com.shiftapp.settings.breakrule.BreakRuleRepository;
import com.shiftapp.restaurants.RestaurantRepository;
import com.shiftapp.settings.department.Department;
import com.shiftapp.users.User;
import com.shiftapp.users.UserRepository;
import com.shiftapp.users.UserRole;
import com.shiftapp.attendance.note.AttendanceDayNote;
import com.shiftapp.attendance.note.AttendanceDayNoteRepository;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestTemplate;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;
import java.time.ZoneId;
import java.time.OffsetDateTime;
import java.time.Duration;
import java.time.LocalTime;
import java.time.Instant;

@Service
public class ReportService {

    private final UserRepository       userRepository;
    private final PreferenceRepository preferenceRepository;
    private final RestaurantRepository restaurantRepository;
    private final TimeRecordRepository timeRecordRepository;
    private final BreakRuleRepository  breakRuleRepository;
    private final AttendanceDayNoteRepository attendanceDayNoteRepository;
    private final ObjectMapper         objectMapper;

    @Value("${report.service.url:http://localhost:8001}")
    private String reportServiceUrl;

    private static final String hotelName = "ホテル・ヘリテイジ飯能sta．";
    private static final ZoneId ZONE = ZoneId.of("Asia/Tokyo");

    public ReportService(UserRepository userRepository,
                PreferenceRepository preferenceRepository,
                RestaurantRepository restaurantRepository,
                TimeRecordRepository timeRecordRepository,
                BreakRuleRepository breakRuleRepository,
                AttendanceDayNoteRepository attendanceDayNoteRepository,
                ObjectMapper objectMapper) {
        this.userRepository       = userRepository;
        this.preferenceRepository = preferenceRepository;
        this.restaurantRepository = restaurantRepository;
        this.timeRecordRepository = timeRecordRepository;
        this.breakRuleRepository  = breakRuleRepository;
        this.attendanceDayNoteRepository = attendanceDayNoteRepository;
        this.objectMapper         = objectMapper;
    }

    // ── Публичные методы ─────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public byte[] generateShiftDept(Long restaurantId, String ym, String department) {
        Map<String, Object> payload = buildPayload(restaurantId, ym, department);
        return callPython("/generate/shift/dept", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateShiftAll(Long restaurantId, String ym) {
        Map<String, Object> payload = buildPayload(restaurantId, ym, null);
        return callPython("/generate/shift/all", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateTimesheet(Long restaurantId, String ym) {
        Map<String, Object> payload = buildPayload(restaurantId, ym, null);
        return callPython("/generate/timesheet", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateShiftFiltered(Long restaurantId, String ym, List<Long> userIds) {
        Map<String, Object> payload = buildPayloadForUsers(restaurantId, ym, userIds);
        return callPython("/generate/shift/all", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateShiftAllRange(Long restaurantId, LocalDate from, LocalDate to) {
        Map<String, Object> payload = buildPayloadRange(restaurantId, from, to, null);
        return callPython("/generate/shift/all/range", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateShiftDeptRange(Long restaurantId, LocalDate from, LocalDate to, String department) {
        Map<String, Object> payload = buildPayloadRange(restaurantId, from, to, department);
        return callPython("/generate/shift/dept/range", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateTimesheetRange(Long restaurantId, LocalDate from, LocalDate to) {
        Map<String, Object> payload = buildPayloadRange(restaurantId, from, to, null);
        return callPython("/generate/timesheet/range", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateShiftFilteredRange(Long restaurantId, LocalDate from, LocalDate to, List<Long> userIds) {
        Map<String, Object> payload = buildPayloadForUsersRange(restaurantId, from, to, userIds);
        return callPython("/generate/shift/all/range", payload);
    }

    // Excel シフト管理 «как на экране»: сотрудники/порядок, 表示列, 表示フィルター
    @Transactional(readOnly = true)
    public byte[] generateShiftScreen(Long restaurantId, LocalDate from, LocalDate to, List<Long> userIds,
                                      List<String> columns, List<String> workplaces) {
        Map<String, Object> payload = buildPayloadForUsersRange(restaurantId, from, to, userIds);
        payload.put("columns",    columns);     // null = все колонки
        payload.put("workplaces", workplaces);  // null = все места / 休み
        return callPython("/generate/shift/screen", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateAttendanceTimesheet(Long restaurantId, String ym) {
        Map<String, Object> payload = buildAttendancePayload(restaurantId, ym);
        return callPython("/generate/attendance/timesheet", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateAttendanceTimesheetFiltered(Long restaurantId, LocalDate from, LocalDate to, List<Long> userIds) {
        return generateAttendanceTimesheetFiltered(restaurantId, from, to, userIds, null, null, true, null);
    }

    // Excel 勤怠集計表 «как на экране»: колонки, строки и цветовые подсказки берутся из настроек экрана
    @Transactional(readOnly = true)
    public byte[] generateAttendanceTimesheetFiltered(Long restaurantId, LocalDate from, LocalDate to, List<Long> userIds,
                List<String> columns, List<String> rows, boolean showColors,
                Integer overtimeThresholdMinutes) {
        Map<String, Object> payload = buildAttendancePayloadRange(restaurantId, from, to, userIds);
        payload.put("columns",    columns);    // null = все колонки
        payload.put("rows",       rows);       // null = все строки
        payload.put("showColors", showColors);
        payload.put("overtimeThresholdMinutes", overtimeThresholdMinutes); // 所定労働時間 → строка 残業
        return callPython("/generate/attendance/timesheet/filtered", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateAttendanceList(Long restaurantId, String ym) {
        Map<String, Object> payload = buildAttendancePayload(restaurantId, ym);
        return callPython("/generate/attendance/list", payload);
    }

    @Transactional(readOnly = true)
    public byte[] generateAttendanceSessions(Long restaurantId, LocalDate from, LocalDate to, List<Long> userIds,
        List<String> visibleColumns, Integer overtimeThresholdMinutes) {
        Map<String, Object> payload = buildAttendanceSessionsPayload(restaurantId, from, to, userIds, visibleColumns);
        payload.put("overtimeThresholdMinutes", overtimeThresholdMinutes); // колонка 残業（所定超過）
        return callPython("/generate/attendance/sessions", payload);
    }
    // ── Сборка данных ────────────────────────────────────────────────────

    private Map<String, Object> buildPayload(Long restaurantId, String ym, String department) {
        YearMonth yearMonth  = YearMonth.parse(ym);
        LocalDate monthStart = yearMonth.atDay(1);
        LocalDate monthEnd   = yearMonth.atEndOfMonth();

        List<User> allStaff = userRepository.findAllByRestaurant_IdOrderByIdDesc(restaurantId)
                .stream()
                .filter(u -> (u.getRole() == UserRole.STAFF || u.getRole() == UserRole.MANAGER) && u.isActive())
                .toList();

        List<User> staffList = department == null ? allStaff : allStaff.stream()
                .filter(u -> u.getDepartments().stream()
                        .anyMatch(d -> d.getName().equals(department)))
                .toList();

        List<Preference> allPrefs = preferenceRepository
                .findByRestaurant_IdAndWorkDateBetweenWithSlots(restaurantId, monthStart, monthEnd);

        Map<Long, Map<LocalDate, Preference>> byUser = new HashMap<>();
        for (Preference p : allPrefs) {
            byUser.computeIfAbsent(p.getUser().getId(), k -> new HashMap<>())
                  .put(p.getWorkDate(), p);
        }

        List<Map<String, Object>> staffData = new ArrayList<>();
        for (User u : staffList) {
            Map<LocalDate, Preference> prefMap =
                    byUser.getOrDefault(u.getId(), Collections.emptyMap());

            List<Map<String, Object>> days = new ArrayList<>();
            for (LocalDate date = monthStart; !date.isAfter(monthEnd); date = date.plusDays(1)) {
                Preference p = prefMap.get(date);
                days.add(buildDay(date, p));
            }

            Map<String, Object> staffEntry = new LinkedHashMap<>();
            staffEntry.put("userId",      u.getId());
            staffEntry.put("userName",    u.getFullName());
            staffEntry.put("position",    u.getPosition());
            staffEntry.put("departments", u.getDepartments().stream()
                    .map(Department::getName).toList());
            staffEntry.put("days", days);
            staffData.add(staffEntry);
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("ym",         ym);
        payload.put("hotelName",  hotelName);
        payload.put("department", department);
        payload.put("staff",      staffData);
        payload.put("breakRules", buildBreakRulesPayload(restaurantId));
        return payload;
    }

    private List<Map<String, Object>> buildBreakRulesPayload(Long restaurantId) {
        return breakRuleRepository.findByRestaurant_IdOrderByThresholdMinutesAsc(restaurantId)
                .stream()
                .map(r -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("thresholdMinutes", r.getThresholdMinutes());
                    m.put("breakMinutes",     r.getBreakMinutes());
                    return m;
                })
                .toList();
    }

    private Map<String, Object> buildPayloadForUsers(Long restaurantId, String ym, List<Long> userIds) {
        YearMonth yearMonth  = YearMonth.parse(ym);
        LocalDate monthStart = yearMonth.atDay(1);
        LocalDate monthEnd   = yearMonth.atEndOfMonth();
    
        List<User> allStaff = userRepository.findAllByRestaurant_IdOrderByIdDesc(restaurantId)
                .stream()
                .filter(u -> (u.getRole() == UserRole.STAFF || u.getRole() == UserRole.MANAGER) && u.isActive())
                .filter(u -> userIds.contains(u.getId()))
                .toList();
    
        List<Preference> allPrefs = preferenceRepository
                .findByRestaurant_IdAndWorkDateBetweenWithSlots(restaurantId, monthStart, monthEnd);
    
        Map<Long, Map<LocalDate, Preference>> byUser = new HashMap<>();
        for (Preference p : allPrefs) {
            byUser.computeIfAbsent(p.getUser().getId(), k -> new HashMap<>())
                  .put(p.getWorkDate(), p);
        }
    
        List<Map<String, Object>> staffData = new ArrayList<>();
        for (User u : allStaff) {
            Map<LocalDate, Preference> prefMap =
                    byUser.getOrDefault(u.getId(), Collections.emptyMap());
    
            List<Map<String, Object>> days = new ArrayList<>();
            for (LocalDate date = monthStart; !date.isAfter(monthEnd); date = date.plusDays(1)) {
                days.add(buildDay(date, prefMap.get(date)));
            }
    
            Map<String, Object> staffEntry = new LinkedHashMap<>();
            staffEntry.put("userId",      u.getId());
            staffEntry.put("userName",    u.getFullName());
            staffEntry.put("position",    u.getPosition());
            staffEntry.put("departments", u.getDepartments().stream()
                    .map(Department::getName).toList());
            staffEntry.put("days", days);
            staffData.add(staffEntry);
        }
    
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("ym",         ym);
        payload.put("hotelName",  hotelName);
        payload.put("department", null);
        payload.put("staff",      staffData);
        payload.put("breakRules", buildBreakRulesPayload(restaurantId));
        return payload;
    }
    
    private Map<String, Object> buildPayloadRange(Long restaurantId, LocalDate from, LocalDate to, String department) {
        List<User> allStaff = userRepository.findAllByRestaurant_IdOrderByIdDesc(restaurantId)
                .stream()
                .filter(u -> (u.getRole() == UserRole.STAFF || u.getRole() == UserRole.MANAGER) && u.isActive())
                .toList();

        List<User> staffList = department == null ? allStaff : allStaff.stream()
                .filter(u -> u.getDepartments().stream()
                        .anyMatch(d -> d.getName().equals(department)))
                .toList();

        List<Preference> allPrefs = preferenceRepository
                .findByRestaurant_IdAndWorkDateBetweenWithSlots(restaurantId, from, to);

        Map<Long, Map<LocalDate, Preference>> byUser = new HashMap<>();
        for (Preference p : allPrefs) {
            byUser.computeIfAbsent(p.getUser().getId(), k -> new HashMap<>())
                  .put(p.getWorkDate(), p);
        }

        List<Map<String, Object>> staffData = new ArrayList<>();
        for (User u : staffList) {
            Map<LocalDate, Preference> prefMap =
                    byUser.getOrDefault(u.getId(), Collections.emptyMap());

            List<Map<String, Object>> days = new ArrayList<>();
            for (LocalDate date = from; !date.isAfter(to); date = date.plusDays(1)) {
                Preference p = prefMap.get(date);
                days.add(buildDay(date, p));
            }

            Map<String, Object> staffEntry = new LinkedHashMap<>();
            staffEntry.put("userId",      u.getId());
            staffEntry.put("userName",    u.getFullName());
            staffEntry.put("position",    u.getPosition());
            staffEntry.put("departments", u.getDepartments().stream()
                    .map(Department::getName).toList());
            staffEntry.put("days", days);
            staffData.add(staffEntry);
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("fromDate",   from.toString());
        payload.put("toDate",     to.toString());
        payload.put("hotelName",  hotelName);
        payload.put("department", department);
        payload.put("staff",      staffData);
        payload.put("breakRules", buildBreakRulesPayload(restaurantId));
        return payload;
    }

    private Map<String, Object> buildPayloadForUsersRange(Long restaurantId, LocalDate from, LocalDate to, List<Long> userIds) {
        // Явный список с экрана — берём как есть (в т.ч. неактивных) и в порядке экрана
        Map<Long, User> byId = new HashMap<>();
        for (User u : userRepository.findAllByRestaurant_IdOrderByIdDesc(restaurantId)) {
            if ((u.getRole() == UserRole.STAFF || u.getRole() == UserRole.MANAGER) && userIds.contains(u.getId())) {
                byId.put(u.getId(), u);
            }
        }
        List<User> allStaff = userIds.stream().distinct().map(byId::get).filter(Objects::nonNull).toList();

        List<Preference> allPrefs = preferenceRepository
                .findByRestaurant_IdAndWorkDateBetweenWithSlots(restaurantId, from, to);

        Map<Long, Map<LocalDate, Preference>> byUser = new HashMap<>();
        for (Preference p : allPrefs) {
            byUser.computeIfAbsent(p.getUser().getId(), k -> new HashMap<>())
                  .put(p.getWorkDate(), p);
        }

        List<Map<String, Object>> staffData = new ArrayList<>();
        for (User u : allStaff) {
            Map<LocalDate, Preference> prefMap =
                    byUser.getOrDefault(u.getId(), Collections.emptyMap());

            List<Map<String, Object>> days = new ArrayList<>();
            for (LocalDate date = from; !date.isAfter(to); date = date.plusDays(1)) {
                days.add(buildDay(date, prefMap.get(date)));
            }

            Map<String, Object> staffEntry = new LinkedHashMap<>();
            staffEntry.put("userId",      u.getId());
            staffEntry.put("sortOrder",   u.getSortOrder());   // колонка № в Excel
            staffEntry.put("userName",    u.getFullName());
            staffEntry.put("position",    u.getPosition());
            staffEntry.put("departments", u.getDepartments().stream()
                    .map(Department::getName).toList());
            staffEntry.put("days", days);
            staffData.add(staffEntry);
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("fromDate",   from.toString());
        payload.put("toDate",     to.toString());
        payload.put("hotelName",  hotelName);
        payload.put("department", null);
        payload.put("staff",      staffData);
        payload.put("breakRules", buildBreakRulesPayload(restaurantId));
        return payload;
    }

    private Map<String, Object> buildAttendancePayload(Long restaurantId, String ym) {
        YearMonth yearMonth  = YearMonth.parse(ym);
        LocalDate monthStart = yearMonth.atDay(1);
        LocalDate monthEnd   = yearMonth.atEndOfMonth();

        List<User> allStaff = userRepository.findAllByRestaurant_IdOrderByIdDesc(restaurantId)
                .stream()
                .filter(u -> (u.getRole() == UserRole.STAFF || u.getRole() == UserRole.MANAGER) && u.isActive())
                .toList();

        List<TimeRecord> records = timeRecordRepository.findByRestaurantAndDateRange(restaurantId, monthStart, monthEnd);
        Map<Long, Map<LocalDate, List<TimeRecord>>> byUser = new HashMap<>();
        for (TimeRecord t : records) {
            byUser.computeIfAbsent(t.getUser().getId(), k -> new HashMap<>())
                  .computeIfAbsent(t.getWorkDate(), k -> new ArrayList<>())
                  .add(t);
        }

        List<Preference> allPrefs = preferenceRepository
                .findByRestaurant_IdAndWorkDateBetweenWithSlots(restaurantId, monthStart, monthEnd);
        Map<Long, Map<LocalDate, Preference>> prefByUser = new HashMap<>();
        for (Preference p : allPrefs) {
            prefByUser.computeIfAbsent(p.getUser().getId(), k -> new HashMap<>())
                      .put(p.getWorkDate(), p);
        }

        List<BreakRule> breakRules = breakRuleRepository.findByRestaurant_IdOrderByThresholdMinutesAsc(restaurantId);

        List<Map<String, Object>> staffData = new ArrayList<>();
        for (User u : allStaff) {
            Map<LocalDate, List<TimeRecord>> recMap = byUser.getOrDefault(u.getId(), Collections.emptyMap());
            Map<LocalDate, Preference> prefMap = prefByUser.getOrDefault(u.getId(), Collections.emptyMap());

            List<Map<String, Object>> days = new ArrayList<>();
            for (LocalDate date = monthStart; !date.isAfter(monthEnd); date = date.plusDays(1)) {
                days.add(buildAttendanceDay(date, recMap.get(date), prefMap.get(date), breakRules));
            }

            Map<String, Object> staffEntry = new LinkedHashMap<>();
            staffEntry.put("userId",      u.getId());
            staffEntry.put("userName",    u.getFullName());
            staffEntry.put("position",    u.getPosition());
            staffEntry.put("departments", u.getDepartments().stream()
                    .map(Department::getName).toList());
            staffEntry.put("days", days);
            staffData.add(staffEntry);
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("ym",        ym);
        payload.put("hotelName", hotelName);
        payload.put("staff",     staffData);
        return payload;
    }

    private Map<String, Object> buildAttendancePayloadRange(Long restaurantId, LocalDate from, LocalDate to, List<Long> userIds) {
        // 勤務状況 — ключ "userId_date" → label (сохранённая копия, не текущее название из справочника)
        Map<String, String> noteMap = new HashMap<>();
        for (AttendanceDayNote n : attendanceDayNoteRepository.findByRestaurant_IdAndWorkDateBetween(restaurantId, from, to)) {
            noteMap.put(n.getUser().getId() + "_" + n.getWorkDate(), n.getLabel());
        }
        boolean byIds = userIds != null && !userIds.isEmpty();
        List<User> candidates = userRepository.findAllByRestaurant_IdOrderByIdDesc(restaurantId)
                .stream()
                .filter(u -> u.getRole() == UserRole.STAFF || u.getRole() == UserRole.MANAGER)
                // Явный список с экрана — берём как есть (в т.ч. неактивных, если они показаны на экране);
                // без списка — только активные, как раньше
                .filter(u -> byIds ? userIds.contains(u.getId()) : u.isActive())
                .toList();

        List<User> allStaff;
        if (byIds) {
            // Порядок — как на экране (в том порядке, в каком фронт прислал id)
            Map<Long, User> byId = new HashMap<>();
            for (User u : candidates) byId.put(u.getId(), u);
            allStaff = userIds.stream().distinct().map(byId::get).filter(Objects::nonNull).toList();
        } else {
            allStaff = candidates;
        }

        List<TimeRecord> records = timeRecordRepository.findByRestaurantAndDateRange(restaurantId, from, to);
        Map<Long, Map<LocalDate, List<TimeRecord>>> byUser = new HashMap<>();
        for (TimeRecord t : records) {
            byUser.computeIfAbsent(t.getUser().getId(), k -> new HashMap<>())
                  .computeIfAbsent(t.getWorkDate(), k -> new ArrayList<>())
                  .add(t);
        }

        List<Preference> allPrefs = preferenceRepository
                .findByRestaurant_IdAndWorkDateBetweenWithSlots(restaurantId, from, to);
        Map<Long, Map<LocalDate, Preference>> prefByUser = new HashMap<>();
        for (Preference p : allPrefs) {
            prefByUser.computeIfAbsent(p.getUser().getId(), k -> new HashMap<>())
                      .put(p.getWorkDate(), p);
        }

        List<BreakRule> breakRules = breakRuleRepository.findByRestaurant_IdOrderByThresholdMinutesAsc(restaurantId);

        List<Map<String, Object>> staffData = new ArrayList<>();
        for (User u : allStaff) {
            Map<LocalDate, List<TimeRecord>> recMap = byUser.getOrDefault(u.getId(), Collections.emptyMap());
            Map<LocalDate, Preference> prefMap = prefByUser.getOrDefault(u.getId(), Collections.emptyMap());

            List<Map<String, Object>> days = new ArrayList<>();
            for (LocalDate date = from; !date.isAfter(to); date = date.plusDays(1)) {
                Map<String, Object> day = buildAttendanceDay(date, recMap.get(date), prefMap.get(date), breakRules);
                day.put("note", noteMap.get(u.getId() + "_" + date));
                days.add(day);
            }

            Map<String, Object> staffEntry = new LinkedHashMap<>();
            staffEntry.put("userId",      u.getId());
            staffEntry.put("sortOrder",   u.getSortOrder());   // колонка № в Excel
            staffEntry.put("userName",    u.getFullName());
            staffEntry.put("position",    u.getPosition());
            staffEntry.put("departments", u.getDepartments().stream()
                    .map(Department::getName).toList());
            staffEntry.put("days", days);
            staffData.add(staffEntry);
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("fromDate",  from.toString());
        payload.put("toDate",    to.toString());
        payload.put("hotelName", hotelName);
        payload.put("staff",     staffData);
        return payload;
    }

    private Map<String, Object> buildAttendanceDay(LocalDate date, List<TimeRecord> recs, Preference pref, List<BreakRule> breakRules) {
        Map<String, Object> day = new LinkedHashMap<>();
        day.put("date", date.toString());

        // Группируем пробивки в сессии: CLOCK_IN → (BREAK_START/END) → CLOCK_OUT
        List<Map<String, Object>> sessions = new ArrayList<>();
        if (recs != null && !recs.isEmpty()) {
            List<TimeRecord> sorted = new ArrayList<>(recs);
            sorted.sort(Comparator.comparing(TimeRecord::getRecordedAt));

            Map<String, Object> current = null;
            for (TimeRecord r : sorted) {
                switch (r.getRecordType()) {
                    case CLOCK_IN -> {
                        if (current != null) sessions.add(current); // незакрытая предыдущая
                        current = new LinkedHashMap<>();
                        current.put("clockIn",    toJstIso(r.getRecordedAt()));
                        current.put("clockOut",   null);
                        current.put("breakStart", null);
                        current.put("breakEnd",   null);
                    }
                    case BREAK_START -> { if (current != null) current.put("breakStart", toJstIso(r.getRecordedAt())); }
                    case BREAK_END   -> { if (current != null) current.put("breakEnd",   toJstIso(r.getRecordedAt())); }
                    case CLOCK_OUT   -> {
                        if (current != null) {
                            current.put("clockOut", toJstIso(r.getRecordedAt()));
                            current.put("autoBreakMinutes", r.getAutoBreakMinutes());
                            sessions.add(current);
                            current = null;
                        }
                    }
                }
            }
            if (current != null) sessions.add(current); // смена ещё открыта
        }

        // Плановые слоты дня, отсортированные по времени начала — для сопоставления с сессиями по порядку
        boolean hasShift = pref != null && !pref.isOff() && !pref.getSlots().isEmpty();
        List<ShiftSlot> sortedSlots = hasShift
                ? pref.getSlots().stream()
                    .filter(sl -> sl.getStartTime() != null)
                    .sorted(Comparator.comparing(ShiftSlot::getStartTime))
                    .toList()
                : Collections.emptyList();

        // Сессии тоже уже в хронологическом порядке (собраны по возрастанию recordedAt)
        for (int i = 0; i < sessions.size(); i++) {
            ShiftSlot slot = i < sortedSlots.size() ? sortedSlots.get(i) : null;
            computeSessionOfficial(sessions.get(i), slot, date, breakRules);
        }

        day.put("sessions", sessions);
        day.put("hasShift", hasShift);
        if (hasShift) {
            String shiftStart = sortedSlots.stream()
                    .map(sl -> sl.getStartTime().toString()).findFirst().orElse(null);
            String shiftEnd = pref.getSlots().stream()
                    .map(ShiftSlot::getEndTime).filter(Objects::nonNull)
                    .map(Object::toString).sorted(Comparator.reverseOrder()).findFirst().orElse(null);
            day.put("shiftStart", shiftStart);
            day.put("shiftEnd",   shiftEnd);
        } else {
            day.put("shiftStart", null);
            day.put("shiftEnd",   null);
        }

        return day;
    }

    // ── Округление по плану (勤怠管理・実績) ────────────────────────────────

    private static final long HALF_HOUR_MILLIS = 30L * 60 * 1000;

    // 出勤/休憩開始: строго вверх к получасу (даже если ровно на отметке)
    private Instant roundUpHalfHour(Instant instant) {
        long bucket = Math.floorDiv(instant.toEpochMilli(), HALF_HOUR_MILLIS) + 1;
        return Instant.ofEpochMilli(bucket * HALF_HOUR_MILLIS);
    }

    // 退勤/休憩終了: строго вниз к получасу (даже если ровно на отметке)
    private Instant roundDownHalfHour(Instant instant) {
        long bucket = Math.floorDiv(instant.toEpochMilli() - 1, HALF_HOUR_MILLIS);
        return Instant.ofEpochMilli(bucket * HALF_HOUR_MILLIS);
    }

    // Округление ДЛИТЕЛЬНОСТИ перерыва (не меток) к ближайшим 30 мин
    private int roundNearestHalfHourMinutes(int mins) {
        return (int) (Math.round(mins / 30.0) * 30);
    }

    private Instant parseIsoToInstant(String iso) {
        if (iso == null) return null;
        try {
            return OffsetDateTime.parse(iso).toInstant();
        } catch (Exception e) {
            return null;
        }
    }

    private Instant planTimeToInstant(LocalDate date, LocalTime time) {
        if (date == null || time == null) return null;
        return date.atTime(time).atZone(ZONE).toInstant();
    }

    // Плановая длительность перерыва слота: ручной override, иначе авто по 休憩ルール от ПЛАНОВОЙ длительности
    private int plannedSlotBreakMinutes(ShiftSlot slot, List<BreakRule> breakRules) {
        if (slot == null) return 0;
        if (slot.getBreakOverrideMinutes() != null) return slot.getBreakOverrideMinutes();
        LocalTime start = slot.getStartTime();
        LocalTime end = slot.getEndTime();
        if (start == null || end == null) return 0;
        int startMin = start.getHour() * 60 + start.getMinute();
        int endMin = end.getHour() * 60 + end.getMinute();
        if (endMin <= startMin) endMin += 24 * 60;
        return autoBreakMinutes(endMin - startMin, breakRules);
    }

    // Основной расчёт официального 出勤/退勤/休憩/実働 для одной сессии — мутирует переданную map
    private void computeSessionOfficial(Map<String, Object> session, ShiftSlot slot, LocalDate date, List<BreakRule> breakRules) {
        boolean hasPlan = slot != null;

        Instant clockIn  = parseIsoToInstant((String) session.get("clockIn"));
        Instant clockOut = parseIsoToInstant((String) session.get("clockOut"));

        Instant planStart = null, planEnd = null;
        if (hasPlan) {
            planStart = planTimeToInstant(date, slot.getStartTime());
            planEnd   = planTimeToInstant(date, slot.getEndTime());
            if (planStart != null && planEnd != null) {
                boolean nextDay = slot.isNextDay() || !planEnd.isAfter(planStart);
                if (nextDay) planEnd = planEnd.plus(Duration.ofDays(1));
            }
        }

        // 出勤/退勤は常に実際の打刻を丸めた値を使用（予定に関わらず）。
        // 予定との比較は lateIn/earlyOut（色分け用）にのみ使う。
        Instant officialIn = clockIn;
        boolean lateIn = false;
        if (clockIn != null) {
            officialIn = roundUpHalfHour(clockIn);
            if (hasPlan && planStart != null) {
                lateIn = !clockIn.isBefore(planStart);
            }
        }

        Instant officialOut = clockOut;
        boolean earlyOut = false;
        if (clockOut != null) {
            officialOut = roundDownHalfHour(clockOut);
            if (hasPlan && planEnd != null) {
                earlyOut = !clockOut.isAfter(planEnd);
            }
        }

        Instant breakStart = parseIsoToInstant((String) session.get("breakStart"));
        Instant breakEnd   = parseIsoToInstant((String) session.get("breakEnd"));

        int officialBreakMinutes = 0;
        if (hasPlan) {
            int planBreakMin = plannedSlotBreakMinutes(slot, breakRules);
            if (breakStart != null && breakEnd != null) {
                long rawMin = Duration.between(breakStart, breakEnd).toMinutes();
                int roundedMin = roundNearestHalfHourMinutes((int) Math.max(rawMin, 0));
                officialBreakMinutes = roundedMin <= planBreakMin ? planBreakMin : roundedMin;
            } else {
                officialBreakMinutes = planBreakMin;
            }
        } else {
            if (breakStart != null && breakEnd != null) {
                long rawMin = Duration.between(breakStart, breakEnd).toMinutes();
                officialBreakMinutes = (int) Math.max(rawMin, 0);
            } else if (session.get("autoBreakMinutes") != null) {
                // день без смены — перерыв, сохранённый при 退勤 (правила его не меняют)
                officialBreakMinutes = (Integer) session.get("autoBreakMinutes");
            } else if (officialIn != null && officialOut != null) {
                long grossMin = Duration.between(officialIn, officialOut).toMinutes();
                officialBreakMinutes = autoBreakMinutes((int) grossMin, breakRules);
            }
        }

        Integer workMin = null;
        if (officialIn != null && officialOut != null) {
            long grossMin = Duration.between(officialIn, officialOut).toMinutes();
            workMin = (int) Math.max(grossMin - officialBreakMinutes, 0);
        }

        session.put("hasPlan", hasPlan);
        session.put("officialClockIn",  officialIn  != null ? toJstIso(officialIn)  : null);
        session.put("officialClockOut", officialOut != null ? toJstIso(officialOut) : null);
        session.put("officialBreakMinutes", officialBreakMinutes);
        session.put("workMinutes", workMin);
        session.put("lateIn", lateIn);
        session.put("earlyOut", earlyOut);
    }

    private Integer minutesBetweenIso(String startIso, String endIso) {
        if (startIso == null || endIso == null) return null;
        try {
            OffsetDateTime s = OffsetDateTime.parse(startIso);
            OffsetDateTime e = OffsetDateTime.parse(endIso);
            long mins = Duration.between(s, e).toMinutes();
            return mins > 0 ? (int) mins : 0;
        } catch (Exception ex) {
            return null;
        }
    }

    private int autoBreakMinutes(int grossMinutes, List<BreakRule> rules) {
        return rules.stream()
                .filter(r -> grossMinutes > r.getThresholdMinutes())
                .max(Comparator.comparingInt(BreakRule::getThresholdMinutes))
                .map(BreakRule::getBreakMinutes)
                .orElse(0);
    }

    private Map<String, Object> buildAttendanceSessionsPayload(Long restaurantId, LocalDate from, LocalDate to, List<Long> userIds, List<String> visibleColumns) {
        List<TimeRecord> records = timeRecordRepository.findByRestaurantAndDateRange(restaurantId, from, to);

        Map<Long, List<TimeRecord>> byUser = new LinkedHashMap<>();
        for (TimeRecord t : records) {
            Long uid = t.getUser().getId();
            if (userIds != null && !userIds.isEmpty() && !userIds.contains(uid)) continue;
            byUser.computeIfAbsent(uid, k -> new ArrayList<>()).add(t);
        }

        List<Preference> allPrefs = preferenceRepository
                .findByRestaurant_IdAndWorkDateBetweenWithSlots(restaurantId, from, to);
        Map<String, Preference> prefByUserDate = new HashMap<>();
        for (Preference p : allPrefs) {
            prefByUserDate.put(p.getUser().getId() + "_" + p.getWorkDate(), p);
        }

        List<BreakRule> breakRules = breakRuleRepository.findByRestaurant_IdOrderByThresholdMinutesAsc(restaurantId);

        List<Map<String, Object>> sessions = new ArrayList<>();
        for (Map.Entry<Long, List<TimeRecord>> entry : byUser.entrySet()) {
            Long uid = entry.getKey();
            List<TimeRecord> sorted = new ArrayList<>(entry.getValue());
            sorted.sort(Comparator.comparing(TimeRecord::getRecordedAt));

            // Группируем по workDate (это якорь смены — уже назначен корректно при пробивке/правке)
            Map<LocalDate, List<TimeRecord>> byDate = new LinkedHashMap<>();
            for (TimeRecord r : sorted) {
                byDate.computeIfAbsent(r.getWorkDate(), k -> new ArrayList<>()).add(r);
            }

            for (Map.Entry<LocalDate, List<TimeRecord>> dateEntry : byDate.entrySet()) {
                LocalDate date = dateEntry.getKey();
                List<TimeRecord> dayRecs = dateEntry.getValue();

                // Собираем сессии дня: CLOCK_IN → (BREAK_*) → CLOCK_OUT
                List<Map<String, Object>> daySessions = new ArrayList<>();
                Map<String, Object> current = null;
                for (TimeRecord r : dayRecs) {
                    switch (r.getRecordType()) {
                        case CLOCK_IN -> {
                            if (current != null) daySessions.add(current);
                            current = new LinkedHashMap<>();
                            current.put("userId",     uid);
                            current.put("userName",   r.getUser().getFullName());
                            current.put("workDate",   date.toString());
                            current.put("clockIn",    toJstIso(r.getRecordedAt()));
                            current.put("clockOut",   null);
                            current.put("breakStart", null);
                            current.put("breakEnd",   null);
                        }
                        case BREAK_START -> { if (current != null) current.put("breakStart", toJstIso(r.getRecordedAt())); }
                        case BREAK_END   -> { if (current != null) current.put("breakEnd",   toJstIso(r.getRecordedAt())); }
                        case CLOCK_OUT   -> {
                            if (current != null) {
                                current.put("clockOut", toJstIso(r.getRecordedAt()));
                                current.put("autoBreakMinutes", r.getAutoBreakMinutes());
                                daySessions.add(current);
                                current = null;
                            }
                        }
                    }
                }
                if (current != null) daySessions.add(current); // смена ещё открыта

                // Плановые слоты этого дня, по порядку начала — для сопоставления с сессиями
                Preference pref = prefByUserDate.get(uid + "_" + date);
                boolean hasShiftDay = pref != null && !pref.isOff() && !pref.getSlots().isEmpty();
                List<ShiftSlot> sortedSlots = hasShiftDay
                        ? pref.getSlots().stream()
                            .filter(sl -> sl.getStartTime() != null)
                            .sorted(Comparator.comparing(ShiftSlot::getStartTime))
                            .toList()
                        : Collections.emptyList();

                        for (int i = 0; i < daySessions.size(); i++) {
                            Map<String, Object> session = daySessions.get(i);
                            ShiftSlot slot = i < sortedSlots.size() ? sortedSlots.get(i) : null;
        
                            // Официальные (округлённые по плану) значения — та же логика, что в календаре/табеле
                            computeSessionOfficial(session, slot, date, breakRules);
        
                            // 出勤時間/退勤時間 — факт, округлённый (приход вверх, уход вниз), независимо от наличия плана
                            Instant rawClockIn  = parseIsoToInstant((String) session.get("clockIn"));
                            Instant rawClockOut = parseIsoToInstant((String) session.get("clockOut"));
                            Instant roundedIn   = rawClockIn  != null ? roundUpHalfHour(rawClockIn)   : null;
                            Instant roundedOut  = rawClockOut != null ? roundDownHalfHour(rawClockOut) : null;
                            session.put("roundedClockIn",  roundedIn  != null ? toJstIso(roundedIn)  : null);
                            session.put("roundedClockOut", roundedOut != null ? toJstIso(roundedOut) : null);
        
                            // Сырые плановые значения слота — для 出勤予定/退勤予定/予定休憩
                            if (slot != null) {
                                session.put("scheduledClockIn",  slot.getStartTime() != null ? slot.getStartTime().toString() : null);
                                session.put("scheduledClockOut", slot.getEndTime()   != null ? slot.getEndTime().toString()   : null);
                                session.put("scheduledBreakMinutes", plannedSlotBreakMinutes(slot, breakRules));
        
                                Instant[] planInstants = computePlanInstants(slot, date);
                                Integer inOvertime  = computeInOvertimeMinutes(roundedIn, planInstants[0]);
                                Integer outOvertime = computeOutOvertimeMinutes(roundedOut, planInstants[1]);
                                session.put("inOvertimeMinutes",  inOvertime);
                                session.put("outOvertimeMinutes", outOvertime);
                                session.put("overtimeMinutes", (inOvertime != null && outOvertime != null) ? inOvertime + outOvertime : null);
        
                                boolean nd = slot.isNextDay();
                                if (!nd && slot.getStartTime() != null && slot.getEndTime() != null) {
                                    nd = !slot.getEndTime().isAfter(slot.getStartTime());
                                }
                                session.put("nextDay", nd);
                            } else {
                                session.put("scheduledClockIn",  null);
                                session.put("scheduledClockOut", null);
                                session.put("scheduledBreakMinutes", null);
                                session.put("inOvertimeMinutes",  null);
                                session.put("outOvertimeMinutes", null);
                                session.put("overtimeMinutes", null);
                                session.put("nextDay", false);
                            }
        
                            sessions.add(session);
                        }
            }
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("hotelName", hotelName);
        payload.put("fromDate",  from.toString());
        payload.put("toDate",    to.toString());
        payload.put("sessions",  sessions);
        payload.put("visibleColumns", visibleColumns != null ? visibleColumns : Collections.emptyList());
        return payload;
    }

    // 予定の出退勤時刻（Instant, nextDay跨ぎ考慮）を返す。plan無しなら {null, null}
    private Instant[] computePlanInstants(ShiftSlot slot, LocalDate date) {
        if (slot == null) return new Instant[]{null, null};
        Instant planStart = planTimeToInstant(date, slot.getStartTime());
        Instant planEnd   = planTimeToInstant(date, slot.getEndTime());
        if (planStart != null && planEnd != null) {
            boolean nextDay = slot.isNextDay() || !planEnd.isAfter(planStart);
            if (nextDay) planEnd = planEnd.plus(Duration.ofDays(1));
        }
        return new Instant[]{planStart, planEnd};
    }

    // 出勤残業時間 = 予定出勤 − 出勤時間（丸め後）。早く来たら＋、遅刻なら−
    private Integer computeInOvertimeMinutes(Instant roundedIn, Instant planStart) {
        if (roundedIn == null || planStart == null) return null;
        return (int) Duration.between(roundedIn, planStart).toMinutes();
    }

    // 退勤残業時間 = 退勤時間（丸め後） − 予定退勤。遅くまで残れば＋、早退なら−
    private Integer computeOutOvertimeMinutes(Instant roundedOut, Instant planEnd) {
        if (roundedOut == null || planEnd == null) return null;
        return (int) Duration.between(planEnd, roundedOut).toMinutes();
    }

    private String toJstIso(Instant instant) {
        if (instant == null) return null;
        return instant.atZone(ZoneId.of("Asia/Tokyo")).toOffsetDateTime().toString();
    }

    private Map<String, Object> buildDay(LocalDate date, Preference p) {
        Map<String, Object> day = new LinkedHashMap<>();
        day.put("date", date.toString());

        if (p == null || p.isOff() || p.getSlots().isEmpty()) {
            day.put("off",   true);
            day.put("slots", Collections.emptyList());
            return day;
        }

        List<Map<String, Object>> slots = new ArrayList<>();
        for (ShiftSlot s : p.getSlots()) {
            Map<String, Object> slot = new LinkedHashMap<>();
            slot.put("startTime", s.getStartTime() != null ? s.getStartTime().toString() : null);
            slot.put("endTime",   s.getEndTime() != null ? s.getEndTime().toString() : null);
            slot.put("last",      s.isLast());
            slot.put("workplace", s.getWorkplace());
            slot.put("nextDay",   s.isNextDay());
            slot.put("breakOverrideMinutes", s.getBreakOverrideMinutes());
            slots.add(slot);
        }

        day.put("off",   false);
        day.put("slots", slots);
        return day;
    }

    // ── Вызов Python-сервиса ─────────────────────────────────────────────
    private byte[] callPython(String path, Map<String, Object> payload) {
        try {
            RestTemplate restTemplate = new RestTemplate();

            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);

            String json = new String(
                    objectMapper.writeValueAsBytes(payload),
                    java.nio.charset.StandardCharsets.UTF_8);

            HttpEntity<String> entity = new HttpEntity<>(json, headers);

            ResponseEntity<byte[]> response = restTemplate.exchange(
                    reportServiceUrl + path,
                    HttpMethod.POST,
                    entity,
                    byte[].class
            );

            return response.getBody();

        } catch (Exception e) {
            throw new RuntimeException("Failed to call report service: " + e.getMessage(), e);
        }
    }
}