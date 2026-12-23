package com.shiftapp.settings.worktime;

import jakarta.persistence.*;
import java.time.Instant;

/**
 * Общие настройки рабочего времени ресторана (одна строка на ресторан).
 * overtimeThresholdMinutes — 所定労働時間（1日）: всё, что больше за день, считается 残業.
 */
@Entity
@Table(name = "work_settings")
public class WorkSettings {

    public static final int DEFAULT_OVERTIME_THRESHOLD_MINUTES = 460; // 7時間40分

    @Id
    @Column(name = "restaurant_id")
    private Long restaurantId;

    @Column(name = "overtime_threshold_minutes", nullable = false)
    private int overtimeThresholdMinutes = DEFAULT_OVERTIME_THRESHOLD_MINUTES;

    @Column(name = "updated_by")
    private Long updatedBy;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    protected WorkSettings() {}

    public WorkSettings(Long restaurantId) {
        this.restaurantId = restaurantId;
    }

    public Long getRestaurantId() { return restaurantId; }

    public int getOvertimeThresholdMinutes() { return overtimeThresholdMinutes; }
    public void setOvertimeThresholdMinutes(int v) { this.overtimeThresholdMinutes = v; }

    public Long getUpdatedBy() { return updatedBy; }
    public void setUpdatedBy(Long updatedBy) { this.updatedBy = updatedBy; }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}