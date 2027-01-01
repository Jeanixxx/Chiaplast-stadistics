/**
 * Puntos que se revisan en cada tipo de equipo, los mismos que en Informes. Puro.
 *
 * Un preventivo guardado no repite estos textos: dice qué lista usó y una letra por punto (domain/preventivos.js). Por eso una lista
 * de LISTAS no se cambia ni se reordena: lo ya guardado se leería mal. Si los puntos cambian, se agrega otra lista con otro nombre.
 */
export const ZONAS=['Zona 1','Zona 2','Zona 3','Zona 4 (Porta malla)','Zona 5 (Porta malla)','Zona 6 (Porta malla)','Codo Portamalla','Cabezal','Motor Principal'];

export const SOPL=['Soplador 1','Soplador 2','Soplador 3','Soplador 4','Luminaria'];

export const EXT_CHECK=[
  ['ZONA MECÁNICA',['ESTADO DE LOS RODILLOS','ESTADO DE LOS BALEROS DE LOS RODILLOS','ESTADO DE LAS CHUMACERAS','ESTADO DE LAS BANDAS','ESTADO DE LOS MOTORES','ESTADO DE LOS BALEROS DE LOS MOTORES','ESTADO DE LOS REDUCTORES','ESTADO DEL ACEITE DE LOS REDUCTORES DE LOS MOTORES','ESTADO DEL CABEZAL','ESTADO DEL DADO DEL CABEZAL','ESTADO DE LOS PLATOS DE AIRE','ESTADO DE LOS CONDUCTOS DE LOS PLATOS DE AIRE','ESTRUCTURA Y TORNILLERÍA','ESTADO DE HUSILLO Y CAÑON','ESTADO DEL PORTAMALLA','ESTADO DE LAS POLEAS','ESTADO DE LAS CUCHILLAS (RF)']],
  ['ZONA NEUMÁTICA E HIDRÁULICA',['ESTADO DE LOS PISTONES','ESTADO DE LAS VÁLVULAS','ESTADO DE LAS MANGUERAS','ESTADO DEL ACEITE','ESTADO DE LA UNIDAD DE MANTENIMIENTO','ESTADO DE LOS SELLOS Y CONEXIONES']],
  ['ZONA ELÉCTRICA',['ESTADO DE LOS CABLES Y TERMINALES','ESTADO DE LOS CONTACTORES','ESTADO DE LAS PASTILLAS TÉRMICAS','ESTADO DE LOS GUARDAMOTORES','ESTADO DE LOS ESTADOS SÓLIDOS','ESTADO DE LOS PIROMETROS','ESTADO DEL INVERSOR','ESTADO DE LAS PISTAS DE BRONCE','ESTADO DE LA CAJA DE ALIMENTACIÓN DEL CABEZAL','ESTADO DE LOS SOPLADORES','ESTADO DEL PLC','ESTADO DE LAS RESISTENCIAS']]
];

export const MQ=[
 ['Sistema neumático',['Nivel y calidad del aceite del sistema','Fugas y ajuste del sistema completo de aire','Pruebas de respuesta de electroválvulas']],
 ['Motor y transmisión',['Cables expuestos','Rodamientos y guardas funcionando bien']],
 ['Cadenas y bandas',['Levas y opresores bien sujetos','Alineación de cadenas y piñones']],
 ['Rodillos y guías',['Rótulas bien puestas','Pandeos, desgaste o golpes en los ejes']],
 ['Sistema eléctrico',['Sopleteo de tablero y módulos eléctricos','Revisión de resistencias y termopares']],
 ['Sistema electrónico',['Limpieza de la óptica','Reajuste de conectores de los módulos']],
 ['Lubricación general',['Rodamientos lineales y chumaceras','Cadenas y engranajes']],
 ['Tornillería y estructura',['Tornillos completos','Vibración o estructura mal ajustada']],
 ['Limpieza general',['Charcos de aceite, sopleteo y barrido de la zona de la máquina']],
 ['Pruebas de funcionamiento',[]]
];

export const CAM_CHECK=[
  ['ZONA MECÁNICA',['ESTADO DE RODILLOS','ESTADO DE CABEZAL SUPERIOR E INFERIOR','ESTADO DE ROTULAS','ESTADO DE ESTRUCTURA Y TORNILLERÍA','ESTADO DE LA BANDA','ESTADO DE BALEROS','ESTADO DEL MOTOR','ESTADO DE LA MEDIA LUNA','ESTADO DEL CHUC','ESTADO DE LAS CUCHILLAS','ESTADO DEL PISADOR']],
  ['ZONA NEUMÁTICA E HIDRÁULICA',['ESTADO DE LOS PISTONES','ESTADO DE LAS VÁLVULAS','ESTADO DE LAS MANGUERAS','ESTADO DEL ACEITE','ESTADO DE LAS ELECTROVÁLVULAS','ESTADO DEL CHILLER']],
  ['ZONA ELÉCTRICA',['ESTADO DE LOS CABLES Y TERMINALES','ESTADO DE LOS CONTACTORES','ESTADO DE LAS PASTILLAS TÉRMICAS','ESTADO DE LOS GUARDAMOTORES','ESTADO DE LOS ESTADOS SÓLIDOS','ESTADO DE LOS PIROMETROS','ESTADO DEL INVERSOR','ESTADO DEL PLC','ESTADO DE LAS RESISTENCIAS','ESTADO DEL DISPLAY','ESTADO DE SENSORES','ESTADO FOTOCELDAS']]
];

export const DIM_CHECK=[
  ['ZONA MECÁNICA',[
    'ESTADO DE RODILLOS',
    'ESTADO DE CABEZAL SUPERIOR E INFERIOR',
    'ESTADO DE ROTULAS',
    'ESTADO DE ESTRUCTURA Y TORNILLERÍA',
    'ESTADO DE LA BANDA',
    'ESTADO DE BALEROS',
    'ESTADO DEL MOTOR',
    'ESTADO DE LA MEDIA LUNA',
    'ESTADO DEL CHUC',
    'ESTADO DE LAS CUCHILLAS',
    'ESTADO DEL PISADOR'
  ]],
  ['ZONA NEUMÁTICA E HIDRÁULICA',[
    'ESTADO DE LOS PISTONES',
    'ESTADO DE LAS VÁLVULAS',
    'ESTADO DE LAS MANGUERAS',
    'ESTADO DEL ACEITE',
    'ESTADO DE LAS ELECTROVÁLVULAS',
    'ESTADO DEL CHILLER'
  ]],
  ['ZONA ELÉCTRICA',[
    'ESTADO DE LOS CABLES Y TERMINALES',
    'ESTADO DE LOS CONTACTORES',
    'ESTADO DE LAS PASTILLAS TÉRMICAS',
    'ESTADO DE LOS GUARDAMOTORES',
    'ESTADO DE LOS ESTADOS SÓLIDOS',
    'ESTADO DE LOS PIROMETROS',
    'ESTADO DEL INVERSOR',
    'ESTADO DEL PLC',
    'ESTADO DE LAS RESISTENCIAS',
    'ESTADO DEL DISPLAY',
    'ESTADO DE SENSORES',
    'ESTADO FOTOCELDAS'
  ]]
];

const puntosDe=lista=>lista.flatMap(([zona,puntos])=>(puntos.length?puntos:[zona]).map(punto=>[zona,punto]));

/** nombre -> [[zona, punto], ...] */
export const LISTAS={ext:puntosDe(EXT_CHECK),cam:puntosDe(CAM_CHECK),dim:puntosDe(DIM_CHECK),bsl:puntosDe(MQ)};

/** Falta que la planta diga qué puntos llevan estos equipos: se puede dejar un punto sin revisar. */
export const LISTA_POR_CONFIRMAR=new Set(['silo','refiladora','fuelladora','horno','elevador']);
