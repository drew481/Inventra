/**
 * Datos y catálogos compartidos entre el cliente (PWA/APK) y el servidor.
 * Este módulo no tiene dependencias para poder importarse desde Node y Vite.
 */

export const DEFAULT_ADMIN = Object.freeze({
  email: 'admin@inventra.local',
  password: 'Admin123!',
  name: 'Administrador',
});

export const CATEGORIES = [
  'Alimentos y bebidas',
  'Aseo y limpieza',
  'Papelería y oficina',
  'Tecnología',
  'Herramientas',
  'Seguridad industrial',
  'Cuidado personal',
  'Empaques y embalajes',
];

export const PURPOSES = ['Venta', 'Uso interno', 'Producción', 'Consumo', 'Alquiler'];

export const UNITS = ['Unidad', 'Caja', 'Paquete', 'Docena', 'kg', 'g', 'L', 'ml', 'm', 'Rollo'];

export const DISCRETE_UNITS = ['Unidad', 'Caja', 'Paquete', 'Docena', 'Rollo'];

export const UNIT_LABELS = {
  Unidad: 'Unidad',
  Caja: 'Caja',
  Paquete: 'Paquete',
  Docena: 'Docena',
  kg: 'Kilogramo (kg)',
  g: 'Gramo (g)',
  L: 'Litro (L)',
  ml: 'Mililitro (ml)',
  m: 'Metro (m)',
  Rollo: 'Rollo',
};

/** Unidades permitidas para la cantidad de contenido por producto (ej. 500 ml, 1,5 L). */
export const CONTENT_UNITS = ['ml', 'L', 'g', 'kg', 'cm', 'm', 'oz'];

export const CONTENT_UNIT_LABELS = {
  ml: 'Mililitro (ml)',
  L: 'Litro (L)',
  g: 'Gramo (g)',
  kg: 'Kilogramo (kg)',
  cm: 'Centímetro (cm)',
  m: 'Metro (m)',
  oz: 'Onza (oz)',
};

export const MOVEMENT_REASONS = {
  entrada: ['Compra a proveedor', 'Reposición de inventario', 'Devolución de cliente', 'Ajuste de inventario', 'Otro'],
  salida: ['Venta mostrador', 'Pedido corporativo', 'Venta en línea', 'Consumo de oficina', 'Consumo en producción', 'Traslado', 'Otro'],
  baja: ['Producto dañado', 'Vencimiento', 'Merma', 'Pérdida', 'Decomiso', 'Otro'],
};

export const CURRENCIES = [
  { code: 'USD', label: 'Dólar estadounidense (USD)', locale: 'es-EC' },
  { code: 'EUR', label: 'Euro (EUR)', locale: 'es-ES' },
  { code: 'MXN', label: 'Peso mexicano (MXN)', locale: 'es-MX' },
  { code: 'COP', label: 'Peso colombiano (COP)', locale: 'es-CO' },
  { code: 'PEN', label: 'Sol peruano (PEN)', locale: 'es-PE' },
  { code: 'ARS', label: 'Peso argentino (ARS)', locale: 'es-AR' },
  { code: 'CLP', label: 'Peso chileno (CLP)', locale: 'es-CL' },
  { code: 'BOB', label: 'Boliviano (BOB)', locale: 'es-BO' },
  { code: 'PYG', label: 'Guaraní (PYG)', locale: 'es-PY' },
  { code: 'UYU', label: 'Peso uruguayo (UYU)', locale: 'es-UY' },
  { code: 'VES', label: 'Bolívar (VES)', locale: 'es-VE' },
  { code: 'GTQ', label: 'Quetzal (GTQ)', locale: 'es-GT' },
  { code: 'HNL', label: 'Lempira (HNL)', locale: 'es-HN' },
  { code: 'NIO', label: 'Córdoba (NIO)', locale: 'es-NI' },
  { code: 'CRC', label: 'Colón costarricense (CRC)', locale: 'es-CR' },
  { code: 'PAB', label: 'Balboa (PAB)', locale: 'es-PA' },
  { code: 'DOP', label: 'Peso dominicano (DOP)', locale: 'es-DO' },
  { code: 'CUP', label: 'Peso cubano (CUP)', locale: 'es-CU' },
];

export function roundQty(value) {
  return Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;
}

export function isDiscreteUnit(unit) {
  return DISCRETE_UNITS.includes(unit);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PRODUCT_DEFS = [
  {
    code: 'ALM-001',
    name: 'Café molido premium 500 g',
    description: 'Café de origen seleccionado, tueste medio, empaque al vacío de 500 gramos.',
    category: 'Alimentos y bebidas',
    purpose: 'Venta',
    unit: 'Paquete',
    contentQuantity: 500,
    contentUnit: 'g',
    price: 18.9,
    minStock: 10,
    openingStock: 90,
    note: 'Factura 004-1287',
  },
  {
    code: 'ALM-002',
    name: 'Agua purificada 600 ml (caja x24)',
    description: 'Caja con 24 botellas de agua purificada de 600 ml, sin gas.',
    category: 'Alimentos y bebidas',
    purpose: 'Venta',
    unit: 'Caja',
    price: 22.5,
    minStock: 12,
    openingStock: 48,
    special: 'water',
  },
  {
    code: 'ALM-003',
    name: 'Galletas de avena integral 300 g',
    description: 'Galletas horneadas con avena integral y chips de chocolate.',
    category: 'Alimentos y bebidas',
    purpose: 'Venta',
    unit: 'Paquete',
    contentQuantity: 300,
    contentUnit: 'g',
    price: 3.2,
    minStock: 15,
    openingStock: 110,
  },
  {
    code: 'ALM-004',
    name: 'Té verde en sobres (caja x25)',
    description: 'Té verde natural en saquitos individuales para consumo interno.',
    category: 'Alimentos y bebidas',
    purpose: 'Consumo',
    unit: 'Caja',
    price: 9.8,
    minStock: 6,
    openingStock: 18,
    stockMode: 'low',
  },
  {
    code: 'ALM-005',
    name: 'Azúcar morena a granel',
    description: 'Azúcar morena de primera calidad para la línea de producción.',
    category: 'Alimentos y bebidas',
    purpose: 'Producción',
    unit: 'kg',
    price: 1.85,
    minStock: 25,
    openingStock: 160,
  },
  {
    code: 'LIM-001',
    name: 'Detergente líquido multiusos 1 L',
    description: 'Fórmula concentrada para limpieza profunda de superficies lavables.',
    category: 'Aseo y limpieza',
    purpose: 'Venta',
    unit: 'Unidad',
    contentQuantity: 1,
    contentUnit: 'L',
    price: 6.75,
    minStock: 10,
    openingStock: 56,
  },
  {
    code: 'LIM-002',
    name: 'Limpiador de vidrios 500 ml',
    description: 'Limpiador en aerosol para vidrios y espejos, uso institucional.',
    category: 'Aseo y limpieza',
    purpose: 'Uso interno',
    unit: 'Unidad',
    contentQuantity: 500,
    contentUnit: 'ml',
    price: 4.5,
    minStock: 5,
    openingStock: 24,
  },
  {
    code: 'LIM-003',
    name: 'Paños de microfibra (paquete x3)',
    description: 'Paños reutilizables de microfibra, paquete con tres unidades.',
    category: 'Aseo y limpieza',
    purpose: 'Venta',
    unit: 'Paquete',
    price: 7.9,
    minStock: 8,
    openingStock: 32,
  },
  {
    code: 'LIM-004',
    name: 'Alcohol desinfectante 1 L',
    description: 'Alcohol etílico al 70 % para desinfección de áreas comunes.',
    category: 'Aseo y limpieza',
    purpose: 'Consumo',
    unit: 'L',
    price: 5.2,
    minStock: 8,
    openingStock: 26,
  },
  {
    code: 'PAP-001',
    name: 'Resma de papel bond A4',
    description: 'Papel bond blanco de 75 g, 500 hojas, para impresión interna.',
    category: 'Papelería y oficina',
    purpose: 'Uso interno',
    unit: 'Paquete',
    price: 5.6,
    minStock: 10,
    openingStock: 36,
  },
  {
    code: 'PAP-002',
    name: 'Bolígrafos tinta azul (docena)',
    description: 'Bolígrafos de punta media con tinta azul, caja por docena.',
    category: 'Papelería y oficina',
    purpose: 'Venta',
    unit: 'Docena',
    price: 4.8,
    minStock: 8,
    openingStock: 42,
  },
  {
    code: 'PAP-003',
    name: 'Cuaderno universitario 100 hojas',
    description: 'Cuaderno cosido con rayado universitario y portada plastificada.',
    category: 'Papelería y oficina',
    purpose: 'Venta',
    unit: 'Unidad',
    price: 2.4,
    minStock: 20,
    openingStock: 90,
  },
  {
    code: 'PAP-004',
    name: 'Cinta adhesiva transparente',
    description: 'Cinta transparente de 18 mm × 33 m para uso escolar y de oficina.',
    category: 'Papelería y oficina',
    purpose: 'Venta',
    unit: 'Unidad',
    price: 1.25,
    minStock: 20,
    openingStock: 130,
  },
  {
    code: 'TEC-001',
    name: 'Mouse inalámbrico ergonómico',
    description: 'Mouse inalámbrico 2.4 GHz con diseño ergonómico y receptor USB.',
    category: 'Tecnología',
    purpose: 'Venta',
    unit: 'Unidad',
    price: 24.9,
    minStock: 5,
    openingStock: 18,
  },
  {
    code: 'TEC-002',
    name: 'Cable USB-C 1 m',
    description: 'Cable de carga rápida y datos USB-C a USB-A de un metro.',
    category: 'Tecnología',
    purpose: 'Venta',
    unit: 'Unidad',
    price: 8.5,
    minStock: 10,
    openingStock: 48,
  },
  {
    code: 'TEC-003',
    name: 'Teclado mecánico compacto',
    description: 'Teclado mecánico 75 % con switches táctiles e iluminación retroiluminada.',
    category: 'Tecnología',
    purpose: 'Venta',
    unit: 'Unidad',
    price: 68,
    minStock: 4,
    openingStock: 9,
  },
  {
    code: 'TEC-004',
    name: 'Tóner para impresora láser',
    description: 'Cartucho de tóner negro compatible con impresoras láser de oficina.',
    category: 'Tecnología',
    purpose: 'Uso interno',
    unit: 'Unidad',
    price: 52,
    minStock: 5,
    openingStock: 8,
    stockMode: 'low',
  },
  {
    code: 'HER-001',
    name: 'Juego de destornilladores (6 pzas)',
    description: 'Set de seis destornilladores de precisión con mango antideslizante.',
    category: 'Herramientas',
    purpose: 'Venta',
    unit: 'Unidad',
    price: 19.9,
    minStock: 4,
    openingStock: 14,
  },
  {
    code: 'HER-002',
    name: 'Taladro inalámbrico 20 V',
    description: 'Taladro percutor a batería con dos baterías y maletín. Disponible para alquiler.',
    category: 'Herramientas',
    purpose: 'Alquiler',
    unit: 'Unidad',
    price: 95,
    minStock: 2,
    openingStock: 3,
    stockMode: 'none',
  },
  {
    code: 'HER-003',
    name: 'Cinta métrica 5 m',
    description: 'Cinta métrica retráctil de 5 metros con carcasa reforzada.',
    category: 'Herramientas',
    purpose: 'Venta',
    unit: 'Unidad',
    price: 6.3,
    minStock: 10,
    openingStock: 28,
  },
  {
    code: 'HER-004',
    name: 'Guantes de seguridad (docena)',
    description: 'Guantes de protección con recubrimiento de nitrilo, paquete por docena.',
    category: 'Seguridad industrial',
    purpose: 'Consumo',
    unit: 'Docena',
    price: 11.4,
    minStock: 5,
    openingStock: 24,
    stockMode: 'deplete',
  },
  {
    code: 'CUI-001',
    name: 'Gel antibacterial 250 ml',
    description: 'Gel desinfectante para manos con 70 % de alcohol y aloe vera.',
    category: 'Cuidado personal',
    purpose: 'Venta',
    unit: 'Unidad',
    contentQuantity: 250,
    contentUnit: 'ml',
    price: 2.95,
    minStock: 12,
    openingStock: 62,
  },
  {
    code: 'CUI-002',
    name: 'Jabón líquido para manos 500 ml',
    description: 'Jabón líquido con aroma neutro y bomba dosificadora.',
    category: 'Cuidado personal',
    purpose: 'Venta',
    unit: 'Unidad',
    contentQuantity: 500,
    contentUnit: 'ml',
    price: 3.8,
    minStock: 10,
    openingStock: 44,
  },
  {
    code: 'EMP-001',
    name: 'Caja de cartón corrugado 30×30×20 cm',
    description: 'Caja de cartón doble corrugado para embalaje y despacho de pedidos.',
    category: 'Empaques y embalajes',
    purpose: 'Producción',
    unit: 'Unidad',
    price: 1.1,
    minStock: 50,
    openingStock: 280,
  },
  {
    code: 'EMP-002',
    name: 'Cinta de embalaje 48 mm × 100 m',
    description: 'Cinta adhesiva transparente de alta resistencia para sellado de cajas.',
    category: 'Empaques y embalajes',
    purpose: 'Venta',
    unit: 'Rollo',
    price: 2.75,
    minStock: 12,
    openingStock: 72,
  },
  {
    code: 'EMP-003',
    name: 'Film stretch 500 mm × 300 m',
    description: 'Película estirable para paletizado y protección de carga.',
    category: 'Empaques y embalajes',
    purpose: 'Producción',
    unit: 'Rollo',
    price: 12.4,
    minStock: 10,
    openingStock: 14,
    stockMode: 'low',
  },
];

const SALES_DAYS = {
  2: [6, 1],
  3: [8, 4, 0],
  4: [9, 6, 3, 0],
  5: [10, 7, 5, 2, 0],
  6: [10, 8, 6, 4, 2, 0],
};

const WATER_SALES = [8, 10, 8, 9, 7, 8, 6, 9, 9, 10];

function eventReason(type, product, rnd, saleIndex = 0) {
  if (type === 'entrada') {
    if (product.purpose === 'Producción') return 'Compra de materia prima';
    if (product.purpose === 'Uso interno') return 'Reposición de compras';
    const options = ['Compra a proveedor', 'Reposición de inventario'];
    return options[Math.floor(rnd() * options.length) % options.length];
  }
  if (type === 'baja') {
    if (product.category === 'Alimentos y bebidas') return 'Vencimiento';
    if (product.category === 'Cuidado personal' || product.category === 'Aseo y limpieza') return 'Producto dañado';
    return 'Merma';
  }
  if (product.purpose === 'Venta') {
    const options = ['Venta mostrador', 'Pedido corporativo', 'Venta en línea'];
    return options[(saleIndex + Math.floor(rnd() * 2)) % options.length];
  }
  if (product.purpose === 'Uso interno') return 'Consumo de oficina';
  if (product.purpose === 'Consumo') return 'Consumo interno';
  if (product.purpose === 'Producción') return 'Consumo en producción';
  return 'Salida de inventario';
}

/**
 * Construye un conjunto de datos de demostración coherente (productos, movimientos y bitácora).
 * El stock final de cada producto siempre es igual al stock inicial más la suma de sus movimientos.
 * @param {Date} [now]
 */
export function buildSeedData(now = new Date()) {
  const nowMs = now.getTime();
  const DAY = 86400000;
  const HOUR = 3600000;
  const actorEmail = DEFAULT_ADMIN.email;
  const actorName = DEFAULT_ADMIN.name;
  const deviceId = 'seed';
  const rnd = mulberry32(20261224);

  const products = [];
  const movements = [];
  const activities = [];

  const ago = (days, extraHours, extraMinutes = 0) =>
    nowMs - days * DAY - extraHours * HOUR - extraMinutes * 60000;
  const iso = (ms) => new Date(ms).toISOString();

  PRODUCT_DEFS.forEach((def, index) => {
    const productId = `prod-${String(index + 1).padStart(3, '0')}`;
    const discrete = isDiscreteUnit(def.unit);
    const createdMs = ago(24 + (index % 5), 2 + (index % 5), 5 + index);
    const plannedEvents = [];
    let eventSeq = 0;

    const pushEvent = (days, type, quantity, extraHour = 0, note = '') => {
      if (!(quantity > 0)) return;
      eventSeq += 1;
      plannedEvents.push({
        id: `mov-${String(index + 1).padStart(2, '0')}-${String(eventSeq).padStart(2, '0')}`,
        ms: ago(days, extraHour + (eventSeq % 4), (index * 7 + eventSeq * 11) % 55),
        type,
        quantity: discrete ? Math.round(quantity) : roundQty(quantity),
        note,
      });
    };

    const mode = def.stockMode || 'normal';

    if (mode !== 'none') {
      if (def.special === 'water') {
        pushEvent(12, 'entrada', 72, 1, 'Pedido #4821');
        WATER_SALES.forEach((qty, j) => {
          pushEvent(WATER_SALES.length - 1 - j === 0 ? 0 : 11 - j, 'salida', qty, (j % 3) + 1, j % 3 === 0 ? 'Mostrador principal' : '');
        });
        pushEvent(9, 'baja', 2, 2, 'Botellas con fuga en transporte');
      } else if (mode === 'deplete') {
        pushEvent(10, 'salida', def.openingStock * 0.42, 1);
        pushEvent(7, 'salida', def.openingStock * 0.35, 2);
        pushEvent(4, 'salida', def.openingStock * 0.23, 1);
        pushEvent(2, 'baja', def.openingStock, 1, 'Empaque vencido');
      } else if (mode === 'low') {
        const reserve = def.minStock;
        const consumable = def.openingStock - reserve;
        const count = 3;
        const each = discrete ? Math.floor(consumable / count) : roundQty(consumable / count);
        [9, 6, 2].forEach((days, j) => {
          pushEvent(days, 'salida', each, (j % 2) + 1);
        });
      } else {
        const restockQty = discrete ? Math.max(1, Math.round(def.openingStock * (0.36 + rnd() * 0.14))) : roundQty(def.openingStock * (0.32 + rnd() * 0.12));
        pushEvent(12, 'entrada', restockQty, 1 + (index % 3), index === 0 ? 'Factura 004-1287' : '');
        let salesCount = def.purpose === 'Venta' ? 3 + (index % 4) : 2 + (index % 2);
        if (def.purpose === 'Venta' && index % 3 === 0) {
          pushEvent(5, 'entrada', def.openingStock * 0.18, 2);
        }
        const days = SALES_DAYS[salesCount] || SALES_DAYS[3];
        days.forEach((day, j) => {
          const share = 0.09 + rnd() * 0.11;
          const qty = def.openingStock * share;
          pushEvent(day, 'salida', Math.max(discrete ? 1 : 0.25, qty), 1 + (j % 4));
        });
        const bajaChance = def.purpose === 'Venta' ? index % 4 : index % 3;
        if (bajaChance === 0 && def.openingStock >= 12) {
          pushEvent(3, 'baja', discrete ? 1 + (index % 2) : 0.5, 3, '');
        }
      }
    }

    plannedEvents.sort((a, b) => a.ms - b.ms || a.id.localeCompare(b.id));

    let stock = def.openingStock;
    let lastMs = createdMs + DAY;
    const saleCounter = { value: 0 };
    const baseReserve =
      mode === 'deplete' || mode === 'none' ? 0 : mode === 'low' ? def.minStock : Math.max(discrete ? 1 : 0.5, def.openingStock * 0.12);

    for (const ev of plannedEvents) {
      let qty = ev.quantity;
      if (ev.type === 'entrada') {
        stock = roundQty(stock + qty);
      } else {
        const allowed = roundQty(stock - baseReserve);
        qty = Math.min(qty, allowed);
        qty = discrete ? Math.floor(qty) : roundQty(qty);
        if (qty <= 0) continue;
        stock = roundQty(stock - qty);
      }
      if (qty <= 0) continue;

      const reason =
        ev.type === 'salida'
          ? eventReason('salida', def, rnd, saleCounter.value++)
          : eventReason(ev.type, def, rnd);
      const delta = ev.type === 'entrada' ? qty : -qty;
      const movement = {
        id: ev.id,
        productId,
        productCode: def.code,
        productName: def.name,
        type: ev.type,
        quantity: qty,
        delta,
        reason,
        note: ev.note || '',
        createdAt: iso(ev.ms),
        createdBy: actorEmail,
        createdByName: actorName,
        deviceId,
        cancelledAt: null,
        cancelledBy: '',
        cancelledByName: '',
        cancelReason: '',
        pending: false,
        isDemo: true,
      };
      movements.push(movement);
      lastMs = Math.max(lastMs, ev.ms);

      activities.push({
        id: `mov-${ev.id}`,
        timestamp: iso(ev.ms),
        actorEmail,
        actorName,
        action: ev.type,
        productId,
        productName: def.name,
        detail: `${ev.type === 'entrada' ? 'Entrada' : ev.type === 'salida' ? 'Salida' : 'Baja'} de ${formatSeedQty(qty)} ${def.unit} · ${reason}${ev.note ? ` · ${ev.note}` : ''}`,
        pending: false,
        isDemo: true,
      });
    }

    const product = {
      id: productId,
      code: def.code,
      name: def.name,
      description: def.description,
      category: def.category,
      purpose: def.purpose,
      unit: def.unit,
      contentQuantity: def.contentQuantity ?? 0,
      contentUnit: def.contentUnit ?? '',
      price: def.price,
      stock: roundQty(stock),
      minStock: def.minStock,
      active: true,
      createdAt: iso(createdMs),
      updatedAt: iso(lastMs),
      createdBy: actorEmail,
      updatedBy: actorEmail,
      pending: false,
      isDemo: true,
    };
    products.push(product);

    activities.push({
      id: `act-created-${productId}`,
      timestamp: iso(createdMs),
      actorEmail,
      actorName,
      action: 'producto_creado',
      productId,
      productName: def.name,
      detail: `Producto creado con stock inicial de ${formatSeedQty(def.openingStock)} ${def.unit}`,
      pending: false,
      isDemo: true,
    });
  });

  movements.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  activities.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  return {
    generatedAt: iso(nowMs),
    products,
    movements,
    activities,
  };
}

function formatSeedQty(value) {
  const rounded = roundQty(value);
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
}

/** Cálculos de stock / disponibilidad reutilizables */
export function isAvailableForSale(product) {
  return Boolean(product && product.active && product.purpose === 'Venta' && Number(product.stock) > 0);
}

export function isLowStock(product) {
  return Boolean(
    product && product.active && Number(product.stock) > 0 && Number(product.stock) <= Number(product.minStock || 0),
  );
}
