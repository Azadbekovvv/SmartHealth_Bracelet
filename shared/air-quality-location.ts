export function locateForAirQuality(): Promise<Pick<GeolocationCoordinates, 'latitude' | 'longitude'>> {
  if (!globalThis.isSecureContext || !navigator.geolocation) {
    return Promise.reject(new Error('Геолокация недоступна в этом браузере.'));
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve(coords),
      ({ code }) => {
        const message = code === 1
          ? 'Доступ к геолокации запрещён. Проверь разрешения сайта.'
          : code === 3
            ? 'Поиск местоположения занял слишком много времени.'
            : 'Не удалось определить местоположение.';
        reject(new Error(message));
      },
      { enableHighAccuracy: false, maximumAge: 300000, timeout: 8000 },
    );
  });
}
