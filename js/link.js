// Ссылка на место: ?lat=48.5&lng=37.6&z=12 (или ?ll=48.5,37.6)
(function () {
    const params = new URLSearchParams(location.search);
    const pair = (params.get('ll') || '').split(',');
    const number = value => (value ? Number(value) : NaN);

    const lat = number(params.get('lat') || pair[0]);
    const lng = number(params.get('lng') || params.get('lon') || pair[1]);
    const zoom = number(params.get('z'));

    // timeline.js не будет менять вид, если место задано ссылкой
    window.linkView = Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    if (window.linkView) {
        map.setView([lat, lng], zoom >= 1 && zoom <= 18 ? zoom : 12, { animate: false });
    }

    // после перемещения адрес обновляется — его можно копировать
    map.on('moveend', () => {
        const center = map.getCenter().wrap();
        const url = new URL(location.href);
        url.searchParams.delete('ll');
        url.searchParams.delete('lon');
        url.searchParams.set('lat', center.lat.toFixed(5));
        url.searchParams.set('lng', center.lng.toFixed(5));
        url.searchParams.set('z', map.getZoom());
        history.replaceState(null, '', url);
    });
})();
