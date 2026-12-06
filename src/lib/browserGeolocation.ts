const POSITION_UNAVAILABLE = 2;
const TIMEOUT = 3;

export function requestCurrentPosition(
  geolocation: Pick<Geolocation, 'getCurrentPosition'>,
  onSuccess: PositionCallback,
  onError: PositionErrorCallback,
  options: PositionOptions,
  isCurrent = () => true,
): void {
  function handleSuccess(position: GeolocationPosition) {
    if (isCurrent()) onSuccess(position);
  }

  geolocation.getCurrentPosition(handleSuccess, (error) => {
    if (!isCurrent()) return;

    if (error.code !== POSITION_UNAVAILABLE && error.code !== TIMEOUT) {
      onError(error);
      return;
    }

    // Android WebView can take longer to produce a fix, especially with approximate permission.
    geolocation.getCurrentPosition(handleSuccess, (retryError) => {
      if (isCurrent()) onError(retryError);
    }, {
      enableHighAccuracy: false,
      timeout: 20_000,
      maximumAge: Math.max(options.maximumAge ?? 0, 60_000),
    });
  }, options);
}
