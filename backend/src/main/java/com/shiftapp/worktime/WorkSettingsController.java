package com.shiftapp.settings.worktime;

import com.shiftapp.auth.security.CustomUserDetails;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/**
 * 設定 → システム設定 → 残業設定
 *  GET — любой менеджер (значение нужно странице 勤怠管理 для строки 残業)
 *  PUT — только ADMIN (глобальное правило ресторана)
 */
@RestController
@RequestMapping("/api/manager/settings/work")
public class WorkSettingsController {

    private final WorkSettingsService service;

    public WorkSettingsController(WorkSettingsService service) {
        this.service = service;
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MANAGER','ADMIN')")
    public WorkSettingsResponse get(@AuthenticationPrincipal CustomUserDetails user) {
        return new WorkSettingsResponse(service.getOvertimeThresholdMinutes(user.getRestaurantId()));
    }

    @PutMapping
    @PreAuthorize("hasRole('ADMIN')")
    public WorkSettingsResponse set(@AuthenticationPrincipal CustomUserDetails user,
                                    @RequestBody WorkSettingsRequest body) {
        if (body == null || body.overtimeThresholdMinutes() == null) {
            throw new IllegalArgumentException("所定労働時間を入力してください");
        }
        int saved = service.setOvertimeThresholdMinutes(
                user.getRestaurantId(), user.getUserId(), body.overtimeThresholdMinutes());
        return new WorkSettingsResponse(saved);
    }

    public record WorkSettingsRequest(Integer overtimeThresholdMinutes) {}
    public record WorkSettingsResponse(int overtimeThresholdMinutes) {}
}