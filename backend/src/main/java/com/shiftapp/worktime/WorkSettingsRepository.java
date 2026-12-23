package com.shiftapp.settings.worktime;

import org.springframework.data.jpa.repository.JpaRepository;

public interface WorkSettingsRepository extends JpaRepository<WorkSettings, Long> {
}