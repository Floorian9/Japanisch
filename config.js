// Konfiguration. Hier steht nie der API-Key (der liegt nur in IndexedDB, Store "kv").
export const CONFIG = {
  version: '0.9.15',       // erhöhen → Service Worker lädt neu, App zeigt „Update verfügbar“
  voiceId: '',             // Standard-voice_id; Einstellungen (kv) haben Vorrang
  ttsModel: 'eleven_multilingual_v2', // Standardmodell; Einstellungen (kv) haben Vorrang
  newPerDay: 10,
  retention: 0.9,
};
