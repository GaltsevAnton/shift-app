package com.shiftapp.kiosk.dto;

import java.time.Instant;
import java.util.List;

public class StaffStatusResponse {

    // Текущий статус сотрудника за сегодня:
    // NOT_STARTED / WORKING / ON_BREAK / FINISHED
    private String status;
    private Instant clockInAt;
    private Instant clockOutAt;
    private Instant breakStartAt;
    private Instant breakEndAt;
    private String lastPhotoPath;

    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }

    public Instant getClockInAt() { return clockInAt; }
    public void setClockInAt(Instant clockInAt) { this.clockInAt = clockInAt; }

    public Instant getClockOutAt() { return clockOutAt; }
    public void setClockOutAt(Instant clockOutAt) { this.clockOutAt = clockOutAt; }

    public Instant getBreakStartAt() { return breakStartAt; }
    public void setBreakStartAt(Instant breakStartAt) { this.breakStartAt = breakStartAt; }

    public Instant getBreakEndAt() { return breakEndAt; }
    public void setBreakEndAt(Instant breakEndAt) { this.breakEndAt = breakEndAt; }

    public String getLastPhotoPath() { return lastPhotoPath; }
    public void setLastPhotoPath(String lastPhotoPath) { this.lastPhotoPath = lastPhotoPath; }

    private List<TimeRecordEntry> records;

    public List<TimeRecordEntry> getRecords() { return records; }
    public void setRecords(List<TimeRecordEntry> records) { this.records = records; }

    public static class TimeRecordEntry {
        public String type;
        public Instant time;
        public String photoPath;   // фото, снятое при этой отметке (кружок в списке отметок на киоске)
        public TimeRecordEntry(String type, Instant time) {
            this(type, time, null);
        }
        public TimeRecordEntry(String type, Instant time, String photoPath) {
            this.type = type;
            this.time = time;
            this.photoPath = photoPath;
        }
    }
}