/**
 * Format match schedule into a rich, clear local time breakdown
 * that explicitly shows the user's local device time zone without cutting off.
 */
export interface MatchScheduleInfo {
  day: string;
  localTime: string;
  countdown: string | null;
  isLive: boolean;
  fullReadable: string;
}

export function getMatchScheduleInfo(isoDate?: string, scheduledFallback = 'Hoy'): MatchScheduleInfo {
  if (scheduledFallback.includes('Pospuesto') || scheduledFallback.includes('Lluvia')) {
    return {
      day: 'Pospuesto',
      localTime: 'Pospuesto / Lluvia',
      countdown: 'A la espera de reanudación',
      isLive: false,
      fullReadable: 'Pospuesto / Lluvia (A la espera de reanudación)',
    };
  }

  if (!isoDate) {
    return {
      day: 'Hoy',
      localTime: scheduledFallback,
      countdown: null,
      isLive: false,
      fullReadable: `${scheduledFallback} (Hora local)`,
    };
  }

  try {
    const matchDate = new Date(isoDate);
    if (isNaN(matchDate.getTime())) {
      return {
        day: 'Hoy',
        localTime: scheduledFallback,
        countdown: null,
        isLive: false,
        fullReadable: scheduledFallback,
      };
    }

    const now = new Date();
    const diffMs = matchDate.getTime() - now.getTime();
    const diffMins = Math.round(diffMs / (1000 * 60));
    const diffHours = Math.round(diffMs / (1000 * 60 * 60));

    // Formatted time in user's local timezone (e.g. "11:30 a. m." in Colombia, "14:30" in Spain)
    const localTime = matchDate.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    const isToday = matchDate.toDateString() === now.toDateString();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const isTomorrow = matchDate.toDateString() === tomorrow.toDateString();

    let day = isToday
      ? 'Hoy'
      : isTomorrow
        ? 'Mañana'
        : matchDate.toLocaleDateString('es-ES', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
          });
    // Capitalize first letter
    day = day.charAt(0).toUpperCase() + day.slice(1);

    let countdown: string | null = null;
    if (diffMs > 0) {
      if (diffMins < 60) {
        countdown = `Comienza en ${diffMins} min`;
      } else if (diffHours < 24) {
        countdown = `En ${diffHours} ${diffHours === 1 ? 'hora' : 'horas'}`;
      }
    }

    return {
      day,
      localTime,
      countdown,
      isLive: false,
      fullReadable: `${day} a las ${localTime} (Tu hora local)`,
    };
  } catch (e) {
    return {
      day: 'Hoy',
      localTime: scheduledFallback,
      countdown: null,
      isLive: false,
      fullReadable: scheduledFallback,
    };
  }
}
