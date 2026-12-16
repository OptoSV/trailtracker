const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png'
};

class GeoCalculator {
  static EARTH_RADIUS_KM = 6371.0;

  static toRadians(degrees) {
    return (degrees * Math.PI) / 180;
  }

  static calculateDistance(pointA, pointB) {
    const dLat = this.toRadians(pointB.lat - pointA.lat);
    const dLon = this.toRadians(pointB.lon - pointA.lon);
    const lat1 = this.toRadians(pointA.lat);
    const lat2 = this.toRadians(pointB.lat);

    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Number((this.EARTH_RADIUS_KM * c).toFixed(4));
  }
}

class RouteTrack {
  constructor(title, activityType = 'hiking') {
    this.id = `track_${Date.now()}`;
    this.title = title || 'Новый маршрут';
    this.activityType = activityType;
    this.points = [];
    this.totalDistanceKm = 0;
    this.elevationGainM = 0;
    this.createdAt = new Date().toISOString();
  }

  addPoint(lat, lon, altitude = 0, accuracy = 5) {
    if (accuracy > 25) return false;
    const newPoint = { lat, lon, altitude, timestamp: Date.now() };
    if (this.points.length > 0) {
      const prev = this.points[this.points.length - 1];
      const segDist = GeoCalculator.calculateDistance(prev, newPoint);
      if (segDist < 0.003) return false;
      this.totalDistanceKm = Number((this.totalDistanceKm + segDist).toFixed(3));
      if (altitude > prev.altitude) {
        this.elevationGainM += Math.round(altitude - prev.altitude);
      }
    }
    this.points.push(newPoint);
    return true;
  }
}

class TrackRepository {
  constructor(filePath = path.join(__dirname, 'data', 'tracks.json')) {
    this.filePath = filePath;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    if (!fs.existsSync(this.filePath)) {
      fs.writeFileSync(this.filePath, '[]', 'utf8');
    }
  }

  getAll() {
    return JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
  }

  getById(id) {
    return this.getAll().find((t) => t.id === id) || null;
  }

  save(track) {
    const tracks = this.getAll();
    tracks.unshift(track);
    fs.writeFileSync(this.filePath, JSON.stringify(tracks, null, 2), 'utf8');
    return track;
  }

  deleteAll() {
    fs.writeFileSync(this.filePath, '[]', 'utf8');
  }

  toGPX(track) {
    const trkpts = track.points
      .map(
        (p) =>
          `      <trkpt lat="${p.lat}" lon="${p.lon}"><ele>${p.altitude}</ele><time>${new Date(
            p.timestamp
          ).toISOString()}</time></trkpt>`
      )
      .join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="TrailTracker Node.js">
  <trk>
    <name>${track.title}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>`;
  }
}

const repo = new TrackRepository();
const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  // Разрешаем CORS-запросы (на случай открытия index.html напрямую с диска)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const urlObj = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'GET') {
    const staticPath = urlObj.pathname === '/' ? '/index.html' : urlObj.pathname;
    const filePath = path.join(__dirname, staticPath);
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath);
      res.writeHead(200, {
        'Content-Type': (MIME[ext] || 'application/octet-stream') + '; charset=utf-8'
      });
      return res.end(fs.readFileSync(filePath));
    }
  }

  if (req.method === 'GET' && urlObj.pathname === '/') {
    const htmlPath = path.join(__dirname, 'index.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(fs.readFileSync(htmlPath, 'utf8'));
  }

  if (req.method === 'GET' && urlObj.pathname === '/api/tracks') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(repo.getAll()));
  }

  if (req.method === 'GET' && urlObj.pathname === '/api/tracks/gpx') {
    const track = repo.getById(urlObj.searchParams.get('id'));
    if (!track) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ error: 'Маршрут не найден' }));
    }
    res.writeHead(200, {
      'Content-Type': 'application/gpx+xml; charset=utf-8',
      'Content-Disposition': `attachment; filename="${track.id}.gpx"`
    });
    return res.end(repo.toGPX(track));
  }

  if (req.method === 'POST' && urlObj.pathname === '/api/tracks') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      try {
        const { title, activityType, coordinates } = JSON.parse(body);
        const track = new RouteTrack(title, activityType);
        (coordinates || []).forEach((p) =>
          track.addPoint(p.lat, p.lon, p.altitude || 0, p.accuracy || 5)
        );
        const saved = repo.save(track);
        res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(saved));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Некорректные данные JSON' }));
      }
    });
    return;
  }

  if (req.method === 'DELETE' && urlObj.pathname === '/api/tracks') {
    repo.deleteAll();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ status: 'cleared' }));
  }

  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'Маршрут API не найден' }));
});

server.listen(PORT, () => {
  console.log(`Сервер TrailTracker Node.js запущен: http://localhost:${PORT}`);
});
