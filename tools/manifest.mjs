import fs from 'fs';
import path from 'path';

const ROOT_DIR = process.cwd();
const MODELS_DIR = path.join(ROOT_DIR, 'models');
const OUTPUT_FILE = path.join(ROOT_DIR, 'manifest_enriched.json');

// Override manuali per id (o nome file senza estensione): hanno priorità sulle regole automatiche
const OVERRIDES = {
  // Esempi:
  // 'Lungwort Spring': { archetype: 'herbaceous', phenology: 'deciduous', bloomMonths: [4, 5], fruitingMonths: [] },
  // 'orange_tree_3d_model': { archetype: 'tree', phenology: 'evergreen', fruitingMonths: [11, 12, 1, 2, 3] },
};

const EVERGREEN_REGEX =
  /aloe|anthurium|basil|croton|pothos|pathos|jade|cactus|succulent|pilea|monstera|ficus|lemon|limone|orange|arancio|citrus|agrume|zz_|dieffenbachia|calathea|peace_lily|kentia|ivy|edera|fern|felce|rubber|pine|cypress|olive|olea|evergreen|pino|cipresso|olivo|laurus|alloro|boxwood|bosso/;

const TREE_REGEX =
  /\btree\b|\bpine\b|oak|acer|olea|cypress|olive|albero|pino|lemon|limone|orange|arancio|citrus|low_poly_trees/;

const HERBACEOUS_REGEX =
  /mush|grass|fern|herb|flower|fungo|grassland|lungwort|flowering_plant/;

const FRUIT_REGEX = /berry|ripe|set|picking|fruit|frutt|bacch/;

function readGlbJson(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') return null;
  const chunkLength = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  if (chunkType !== 0x4e4f534a) return null; // 'JSON'
  const jsonStr = buf.toString('utf8', 20, 20 + chunkLength);
  return JSON.parse(jsonStr);
}

function collectGlbFiles() {
  const results = [];

  if (fs.existsSync(MODELS_DIR)) {
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(fullPath);
        else if (entry.name.toLowerCase().endsWith('.glb')) {
          results.push(fullPath);
        }
      }
    };
    walk(MODELS_DIR);
  }

  // Fallback: se non ci sono file in models/, controlla eventuali .glb nella root
  if (results.length === 0) {
    for (const entry of fs.readdirSync(ROOT_DIR, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.glb')) {
        results.push(path.join(ROOT_DIR, entry.name));
      }
    }
  }

  return results.sort((a, b) => a.localeCompare(b));
}

function inferMeta(id, filename, gltf) {
  const lower = filename.toLowerCase();
  const nodeNames = (gltf?.nodes || []).map((n) => (n.name || '').toLowerCase());
  const matNames = (gltf?.materials || []).map((m) => (m.name || '').toLowerCase());
  const allText = [id.toLowerCase(), lower, ...nodeNames, ...matNames].join(' ');

  let archetype = 'shrub';
  if (TREE_REGEX.test(allText)) {
    archetype = 'tree';
  } else if (/bush|hedge|cespuglio|rosa|hydrangea/.test(allText)) {
    archetype = 'shrub';
  } else if (HERBACEOUS_REGEX.test(allText)) {
    archetype = 'herbaceous';
  }

  const phenology = EVERGREEN_REGEX.test(allText) ? 'evergreen' : 'deciduous';

  const hasTrunk =
    nodeNames.some((n) => /trunk|bark|stem|wood|tronco/.test(n)) ||
    matNames.some((m) => /trunk|bark|stem|wood|tronco/.test(m));

  const hasFlowers =
    nodeNames.some((n) => /flower|bloom|petal|fiore/.test(n)) ||
    matNames.some((m) => /flower|bloom|petal|fiore/.test(m));

  const hasAlphaBlend = (gltf?.materials || []).some((m) => m.alphaMode === 'BLEND');
  const hasFruit = FRUIT_REGEX.test(allText);

  const base = {
    archetype,
    phenology,
    parts: {
      trunk: hasTrunk,
      flowers: hasFlowers,
      foliageAlphaTest: hasAlphaBlend,
    },
    bloomMonths: hasFlowers ? [4, 5, 6] : [],
    fruitingMonths: hasFruit ? [7, 8, 9, 10] : [],
  };

  const override = OVERRIDES[id];
  if (!override) return base;

  return {
    ...base,
    ...override,
    parts: {
      ...base.parts,
      ...(override.parts || {}),
    },
  };
}

function main() {
  const files = collectGlbFiles();

  const entries = files.map((fullPath) => {
    const stats = fs.statSync(fullPath);
    const relFile = path.relative(ROOT_DIR, fullPath).replace(/\\/g, '/');

    let gltf = null;
    try {
      gltf = readGlbJson(fullPath);
    } catch {
      gltf = null;
    }

    const id = path.basename(relFile, path.extname(relFile));
    const meta = inferMeta(id, relFile, gltf);

    return {
      id,
      file: relFile,
      sizeKB: Math.round(stats.size / 1024),
      ...meta,
      nodes: (gltf?.nodes || []).map((n) => n.name).filter(Boolean).slice(0, 15),
    };
  });

  const manifest = {
    version: '1.0.0',
    updatedAt: new Date().toISOString(),
    totalModels: entries.length,
    models: entries,
  };

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`Generato manifest_enriched.json con ${entries.length} modelli.`);
}

main();
