import { MicError } from '../audio/mic';
import { LiveError } from '../live/session';

export function errorMessageTr(e: unknown): string {
  if (e instanceof MicError) {
    if (e.kind === 'denied') return 'Mikrofon izni gerekiyor. Chrome ayarlarından bu siteye mikrofon izni verip tekrar dene.';
    if (e.kind === 'not_found') return 'Mikrofon bulunamadı. Telefonun mikrofonunu başka bir uygulama kullanıyor olabilir.';
    return 'Mikrofon açılamadı. Sayfayı yenileyip tekrar dene.';
  }
  if (e instanceof LiveError) {
    if (e.kind === 'quota') return "Gemini'nin ücretsiz limiti şu an dolu. Biraz sonra tekrar dene.";
    if (e.kind === 'auth') return 'API anahtarı geçersiz görünüyor. Ayarlardan anahtarını kontrol et.';
    if (e.kind === 'network') return 'Bağlantı koptu. İnternet bağlantını kontrol edip tekrar dene.';
  }
  return 'Bir şeyler ters gitti. Biraz sonra tekrar dene.';
}
