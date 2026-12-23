// ============================================================
//  UNIDADES DE MEDIDA — cómo debe contar el tomador de inventario
//  La clave es el código de unidad_de_medida del kardex (barrasinventario).
//  El saldo del sistema está en ESTA unidad, así que el conteo también.
//  Si aparece un código que no está aquí, la app muestra el código tal cual.
//  Para agregar o corregir una unidad, se edita solo este archivo y se reinicia la app.
// ============================================================
module.exports = {
  UND:   { es: 'UNIDAD',  en: 'UNIT',    guia: 'Cuente cada unidad suelta, una por una.',                                   guiaEn: 'Count every single loose unit.' },
  UN:    { es: 'UNIDAD',  en: 'UNIT',    guia: 'Cuente cada unidad suelta, una por una.',                                   guiaEn: 'Count every single loose unit.' },
  DISP:  { es: 'DISPLAY', en: 'DISPLAY', guia: 'Cuente cada display (tira o cajita exhibidora) completo. No cuente las unidades de adentro.', guiaEn: 'Count each full display (strip or display box), not the units inside.' },
  CAJA:  { es: 'CAJA',    en: 'BOX',     guia: 'Cuente cajas selladas completas. Las cajas abiertas se cuentan aparte.',    guiaEn: 'Count full sealed boxes. Opened boxes are counted separately.' },
  CJ:    { es: 'CAJA',    en: 'BOX',     guia: 'Cuente cajas selladas completas. Las cajas abiertas se cuentan aparte.',    guiaEn: 'Count full sealed boxes. Opened boxes are counted separately.' },
  PAQ:   { es: 'PAQUETE', en: 'PACK',    guia: 'Cuente cada paquete cerrado completo.',                                     guiaEn: 'Count each full closed pack.' },
  PACA:  { es: 'PACA',    en: 'BALE',    guia: 'Cuente cada paca completa, sin abrir.',                                     guiaEn: 'Count each full unopened bale.' },
  FARDO: { es: 'FARDO',   en: 'BUNDLE',  guia: 'Cuente cada fardo completo, sin abrir.',                                    guiaEn: 'Count each full unopened bundle.' },
  BULTO: { es: 'BULTO',   en: 'SACK',    guia: 'Cuente cada bulto completo.',                                               guiaEn: 'Count each full sack.' },
  ARR:   { es: 'ARROBA',  en: 'ARROBA',  guia: 'Cuente arrobas (12,5 kg cada una).',                                        guiaEn: 'Count arrobas (12.5 kg each).' },
  KG:    { es: 'KILO',    en: 'KILO',    guia: 'Pese y anote los kilos. Puede usar decimales (ej. 12,5).',                  guiaEn: 'Weigh and enter kilos. Decimals allowed (e.g. 12.5).' },
  LB:    { es: 'LIBRA',   en: 'POUND',   guia: 'Pese y anote las libras. Puede usar decimales.',                            guiaEn: 'Weigh and enter pounds. Decimals allowed.' },
  DOC:   { es: 'DOCENA',  en: 'DOZEN',   guia: 'Cuente docenas completas (12 unidades cada una).',                          guiaEn: 'Count full dozens (12 units each).' },
  SIX:   { es: 'SIX PACK', en: 'SIX PACK', guia: 'Cuente cada six pack completo.',                                          guiaEn: 'Count each full six pack.' },
  TIRA:  { es: 'TIRA',    en: 'STRIP',   guia: 'Cuente cada tira completa.',                                                guiaEn: 'Count each full strip.' },
  BOL:   { es: 'BOLSA',   en: 'BAG',     guia: 'Cuente cada bolsa completa.',                                               guiaEn: 'Count each full bag.' },
  GAL:   { es: 'GALÓN',   en: 'GALLON',  guia: 'Cuente cada galón.',                                                        guiaEn: 'Count each gallon.' },
};
