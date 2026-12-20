export const languages = ['EN', 'ES', 'TR'] as const;
export type Lang = (typeof languages)[number];

const translations: Record<string, [string, string]> = {
  'Transaction preview': ['Vista de transacción', 'İşlem önizlemesi'],
  'See what a Stellar transaction does in plain English before you sign.': [
    'Ve qué hace una transacción de Stellar en lenguaje claro antes de firmar.',
    'İmzalamadan önce bir Stellar işleminin ne yaptığını açık şekilde görün.',
  ],
  'Sample transactions': ['Transacciones de ejemplo', 'Örnek işlemler'],
  'Verified contract call': ['Llamada verificada', 'Doğrulanmış sözleşme çağrısı'],
  'Active, verified label': ['Etiqueta activa y verificada', 'Etkin, doğrulanmış etiket'],
  'Unlimited token access': ['Acceso ilimitado a tokens', 'Sınırsız token erişimi'],
  'Flags open-ended USDC spending': [
    'Detecta gasto abierto de USDC',
    'Sınırsız USDC harcamasını işaretler',
  ],
  'Hidden extra action': ['Acción oculta adicional', 'Gizli ek işlem'],
  'Catches a sneaky nested call': [
    'Detecta una llamada anidada oculta',
    'Gizli bir iç çağrıyı yakalar',
  ],
  'Revoked label demo': ['Demo de etiqueta revocada', 'İptal edilmiş etiket demosu'],
  'Simulates pulling a label live': [
    'Simula retirar una etiqueta en vivo',
    'Bir etiketin canlı iptalini simüle eder',
  ],
  'What this transaction does': ['Qué hace esta transacción', 'Bu işlem ne yapar'],
  'Sample transaction': ['Transacción de ejemplo', 'Örnek işlem'],
  'Live trust check from Testnet': [
    'Verificación en vivo desde Testnet',
    'Testnet canlı güven kontrolü',
  ],
  'Simulate revocation': ['Simular revocación', 'İptali simüle et'],
  'Test what a wallet shows if the author revokes this label.': [
    'Prueba qué muestra una billetera si el autor revoca esta etiqueta.',
    'Yazar bu etiketi iptal ederse cüzdanın ne göstereceğini test edin.',
  ],
  Active: ['Activo', 'Etkin'],
  Revoked: ['Revocado', 'İptal edildi'],
  'Unlabeled action': ['Acción sin etiqueta', 'Etiketsiz işlem'],
  'No verified description available': [
    'No hay una descripción verificada disponible',
    'Doğrulanmış açıklama mevcut değil',
  ],
  'Built-in Stellar token': ['Token nativo de Stellar', 'Yerleşik Stellar tokeni'],
  'Verified label': ['Etiqueta verificada', 'Doğrulanmış etiket'],
  'Label revoked': ['Etiqueta revocada', 'Etiket iptal edildi'],
  'Label hash mismatch': ['La etiqueta no coincide', 'Etiket özeti uyuşmuyor'],
  'Unverified curator': ['Curador no verificado', 'Doğrulanmamış küratör'],
  'No on-chain label': ['Sin etiqueta en cadena', 'Zincir üzerinde etiket yok'],
  'Trust unchecked': ['Confianza sin verificar', 'Güven doğrulanmadı'],
  'Unlimited spending permission': [
    'Permiso de gasto ilimitado',
    'Sınırsız harcama izni',
  ],
  'Hidden action mismatch': ['Acción oculta no coincide', 'Gizli işlem uyuşmazlığı'],
  'Risk checks': ['Controles de riesgo', 'Risk kontrolleri'],
  'No risks flagged': ['Sin riesgos detectados', 'Risk işaretlenmedi'],
  'View raw XDR & auth tree': [
    'Ver XDR sin procesar y árbol de autorización',
    'Ham XDR ve yetkilendirme ağacını göster',
  ],
  'Paste your own transaction XDR': [
    'Pega tu propia transacción XDR',
    'Kendi işlem XDR verinizi yapıştırın',
  ],
  'Transaction XDR': ['XDR de transacción', 'İşlem XDR'],
  'Raw arguments & source': ['Argumentos y origen', 'Ham argümanlar ve kaynak'],
  'Authorization tree': ['Árbol de autorización', 'Yetkilendirme ağacı'],
  'Preview transaction': ['Ver transacción', 'İşlemi önizle'],
  'Refresh on-chain status': ['Actualizar estado en cadena', 'Zincir durumunu yenile'],
  'Attest contract descriptor': [
    'Certificar descriptor de contrato',
    'Sözleşme tanımlayıcısını onayla',
  ],
  'Approve token spending': ['Aprobar gasto de tokens', 'Token harcamasını onayla'],
  Source: ['Origen', 'Kaynak'],
  Contract: ['Contrato', 'Sözleşme'],
  Function: ['Función', 'İşlev'],
  Envelope: ['Sobre', 'Zarf'],
  Spender: ['Autorizado', 'Harcayan'],
  Owner: ['Propietario', 'Sahip'],
  Allowance: ['Límite', 'Limit'],
  'Expires (ledger)': ['Vence (ledger)', 'Bitiş (defter)'],
  Curator: ['Curador', 'Küratör'],
  'Target Wasm hash': ['Hash Wasm destino', 'Hedef Wasm özeti'],
  'Descriptor SHA-256': ['SHA-256 del descriptor', 'Tanımlayıcı SHA-256'],
  'Descriptor URI': ['URI del descriptor', 'Tanımlayıcı URI'],
  Unlimited: ['Ilimitado', 'Sınırsız'],
  'Reflector estimate': ['Estimación Reflector', 'Reflector tahmini'],
  'Exact estimate': ['Estimación exacta', 'Tam tahmin'],
  'Live Testnet registry': ['Registro Testnet en vivo', 'Canlı Testnet kaydı'],
  'No Soroban contract calls found.': [
    'No se encontraron llamadas a contratos Soroban.',
    'Soroban sözleşme çağrısı bulunamadı.',
  ],
  'No authorization entries': ['Sin entradas de autorización', 'Yetkilendirme kaydı yok'],
  'Fee source': ['Origen de comisión', 'Ücret kaynağı'],
  'Op source': ['Origen de operación', 'İşlem kaynağı'],
  'Display language': ['Idioma de interfaz', 'Arayüz dili'],
  'Decoding transaction…': ['Decodificando transacción…', 'İşlem çözümleniyor…'],
  'Run preview to inspect the transaction.': [
    'Inicia la vista previa para inspeccionar la transacción.',
    'İşlemi incelemek için önizleyin.',
  ],
  'Only Soroban contract calls are shown. Refresh queries live Soroban RPC and the deployed Testnet registry.':
    [
      'Solo se muestran llamadas a contratos Soroban. Actualizar consulta Soroban RPC en vivo y el registro en Testnet.',
      'Yalnızca Soroban sözleşme çağrıları gösterilir. Yenileme canlı Soroban RPC ve Testnet kaydını sorgular.',
    ],
};

export function translate(lang: Lang, key: string) {
  return lang === 'EN' ? key : (translations[key]?.[lang === 'ES' ? 0 : 1] ?? key);
}
