from pydantic import BaseModel
from typing import Optional


class SlotModel(BaseModel):
    startTime: Optional[str] = None
    endTime: Optional[str] = None
    last: bool = False
    workplace: Optional[str] = None
    nextDay: bool = False                       # 退勤が翌日
    breakOverrideMinutes: Optional[int] = None  # ручной перерыв (None = по 休憩ルール)

class DayModel(BaseModel):
    date: str          # "2026-05-01"
    off: bool = False
    slots: list[SlotModel] = []


class StaffModel(BaseModel):
    userId: int
    userName: str
    sortOrder: Optional[int] = None    # колонка №
    position: Optional[str] = None
    departments: list[str] = []
    days: list[DayModel] = []

class DaySessionModel(BaseModel):
    # факт (сырые пробивки) — используется в 打刻一覧
    clockIn: Optional[str] = None
    clockOut: Optional[str] = None
    breakStart: Optional[str] = None
    breakEnd: Optional[str] = None
    # официальные значения (округление по плану 出勤/退勤/休憩) — используется в 勤怠集計表（実績）
    hasPlan: bool = False
    officialClockIn: Optional[str] = None
    officialClockOut: Optional[str] = None
    officialBreakMinutes: Optional[int] = None
    workMinutes: Optional[int] = None
    lateIn: bool = False
    earlyOut: bool = False

class AttendanceDayModel(BaseModel):
    date: str                       # "2026-05-01"
    sessions: list[DaySessionModel] = []   # несколько смен в день — несколько элементов
    hasShift: bool = False
    shiftStart: Optional[str] = None   # "09:00" — из плановой смены, для сравнения
    shiftEnd: Optional[str] = None
    note: Optional[str] = None         # 勤務状況（日時調整/有給/欠勤...）— сохранённая копия названия

class AttendanceStaffModel(BaseModel):
    userId: int
    userName: str
    sortOrder: Optional[int] = None    # колонка №
    position: Optional[str] = None
    departments: list[str] = []
    days: list[AttendanceDayModel] = []


class AttendanceReportRequest(BaseModel):
    ym: str
    hotelName: str = "ホテル・ヘリテイジ飯能sta．"
    staff: list[AttendanceStaffModel] = []
    
class AttendanceReportRangeRequest(BaseModel):
    hotelName: str = "ホテル・ヘリテイジ飯能sta．"
    fromDate: str                       # "2026-08-01"
    toDate: str                         # "2026-08-23"
    staff: list[AttendanceStaffModel] = []
    # Настройки отображения экрана 勤怠管理 (None = показать всё)
    columns: Optional[list[str]] = None   # number / position / department
    rows: Optional[list[str]] = None      # in / out / gross / break / work / overtime / note
    showColors: bool = True               # цветовые подсказки 出勤/退勤
    overtimeThresholdMinutes: Optional[int] = None   # 所定労働時間（1日）; None — строку 残業 не выводим

class SessionModel(BaseModel):
    userId: int
    userName: str
    workDate: str
    # факт (сырые пробивки)
    clockIn: Optional[str] = None
    clockOut: Optional[str] = None
    breakStart: Optional[str] = None
    breakEnd: Optional[str] = None
    # факт, округлённый (出勤時間: вверх, 退勤時間: вниз) — не зависит от наличия плана
    roundedClockIn: Optional[str] = None
    roundedClockOut: Optional[str] = None
    # план (сырые значения слота, без округления)
    scheduledClockIn: Optional[str] = None
    scheduledClockOut: Optional[str] = None
    scheduledBreakMinutes: Optional[int] = None
    nextDay: bool = False   # 退勤予定が翌日にまたがるスロットか（退勤日付（予定）の計算に使用）
    # официальные (округлённые по плану) значения — только для 拘束時間/実働時間
    hasPlan: bool = False
    officialClockIn: Optional[str] = None
    officialClockOut: Optional[str] = None
    officialBreakMinutes: Optional[int] = None
    workMinutes: Optional[int] = None
    lateIn: bool = False
    earlyOut: bool = False
    # 出勤残業時間 = 予定出勤 − 出勤時間（丸め後）。退勤残業時間 = 退勤時間（丸め後） − 予定退勤
    inOvertimeMinutes: Optional[int] = None
    outOvertimeMinutes: Optional[int] = None
    # 残業時間（合計） = inOvertimeMinutes + outOvertimeMinutes。予定がない/未退勤なら null
    overtimeMinutes: Optional[int] = None

class AttendanceSessionsRequest(BaseModel):
    hotelName: str = "ホテル・ヘリテイジ飯能sta．"
    fromDate: str
    toDate: str
    sessions: list[SessionModel] = []
    visibleColumns: list[str] = []   # 空 = 全列表示。画面の表示列トグルと同じキー
    overtimeThresholdMinutes: Optional[int] = None   # 所定労働時間（1日）— для колонки 残業（所定超過）
class BreakRuleModel(BaseModel):
    thresholdMinutes: int
    breakMinutes: int

class ReportRequest(BaseModel):
    ym: str                        # "2026-05"
    hotelName: str = "ホテル・ヘリテイジ飯能sta．"
    department: Optional[str] = None   # для отчёта по отделу
    staff: list[StaffModel] = []
    breakRules: list[BreakRuleModel] = []

class ReportRangeRequest(BaseModel):
    fromDate: str                       # "2026-08-01"
    toDate: str                         # "2026-08-23"
    hotelName: str = "ホテル・ヘリテイジ飯能sta．"
    department: Optional[str] = None
    staff: list[StaffModel] = []
    breakRules: list[BreakRuleModel] = []


class ShiftScreenRequest(ReportRangeRequest):
    # Настройки экрана シフト管理 (None = показать всё)
    columns: Optional[list[str]] = None      # number / position / department
    workplaces: Optional[list[str]] = None   # отмеченные места + "__none__" (без места) + "__off__" (休み)