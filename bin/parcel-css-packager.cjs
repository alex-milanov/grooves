'use strict';

const {createRequire} = require('module');
const req = createRequire(require.resolve('@parcel/packager-css'));
const {Packager} = req('@parcel/plugin');
const {bundleAsync} = req('lightningcss');
const browserslist = req('browserslist');
const {browserslistToTargets} = req('lightningcss');
const invariant = req('assert');
const nullthrows = req('nullthrows');
const SourceMap = req('@parcel/source-map').default;
const {convertSourceLocationToHighlight} = req('@parcel/diagnostic');
const {
  PromiseQueue,
  replaceInlineReferences,
  replaceURLReferences,
} = req('@parcel/utils');

function targetsFor(bundle) {
  const browsers = bundle?.env?.engines?.browsers;
  if (!browsers) return undefined;
  return browserslistToTargets(browserslist(browsers));
}

module.exports = new Packager({
  async package({
    bundle,
    bundleGraph,
    getInlineBundleContents,
    getSourceMapReference,
    logger,
    options,
  }) {
    if (bundle.bundleBehavior === 'inline') {
      let entry = bundle.getMainEntry();
      if (entry?.meta.type === 'attr') {
        return replaceReferences(
          bundle,
          bundleGraph,
          await entry.getCode(),
          await entry.getMap(),
          getInlineBundleContents,
        );
      }
    }

    let queue = new PromiseQueue({maxConcurrent: 32});
    let hoistedImports = [];
    let assetsByPlaceholder = new Map();
    let entry = null;
    let entryContents = '';

    bundle.traverse({
      enter: (node, context) => {
        if (node.type === 'asset' && !context) {
          if (entry == null) {
            entry = node.value.id;
          } else {
            entry = bundle.id;
          }
          assetsByPlaceholder.set(node.value.id, node.value);
          entryContents += `@import "${node.value.id}";\n`;
        }
        return true;
      },
      exit: node => {
        if (node.type === 'dependency') {
          let resolved = bundleGraph.getResolvedAsset(node.value, bundle);
          if (
            node.value.priority === 'sync' &&
            !bundleGraph.isDependencySkipped(node.value) &&
            !resolved
          ) {
            hoistedImports.push(node.value.specifier);
          }
          if (resolved && bundle.hasAsset(resolved)) {
            assetsByPlaceholder.set(
              node.value.meta.placeholder ?? node.value.specifier,
              resolved,
            );
          }
          return;
        }
        let asset = node.value;
        queue.add(() => {
          if (
            !asset.symbols.isCleared &&
            options.mode === 'production' &&
            asset.astGenerator?.type === 'postcss'
          ) {
            return processCSSModule(options, logger, bundleGraph, bundle, asset);
          }
          return Promise.all([
            asset,
            asset.getCode().then(css => {
              if (asset.meta.hasReferences) {
                let replacements = new Map();
                for (let dep of asset.getDependencies()) {
                  for (let [exported, {local}] of dep.symbols) {
                    let resolved = bundleGraph.getResolvedAsset(dep, bundle);
                    if (resolved) {
                      let resolution = bundleGraph.getSymbolResolution(
                        resolved,
                        exported,
                        bundle,
                      );
                      if (resolution.symbol) {
                        replacements.set(local, resolution.symbol);
                      }
                    }
                  }
                }
                if (replacements.size > 0) {
                  let regex = new RegExp([...replacements.keys()].join('|'), 'g');
                  css = css.replace(regex, m =>
                    escapeDashedIdent(replacements.get(m) || m),
                  );
                }
              }
              return css;
            }),
            bundle.env.sourceMap ? asset.getMap() : null,
          ]);
        });
      },
    });

    let outputs = new Map(
      (await queue.run()).map(([asset, code, map]) => [asset, [code, map]]),
    );
    let map = new SourceMap(options.projectRoot);

    // Pass the bundle browserslist through so Chrome 83 keeps max-width queries
    // instead of lightningcss range syntax, which that WebView cannot parse.
    let res = await bundleAsync({
      filename: nullthrows(entry),
      sourceMap: !!bundle.env.sourceMap,
      targets: targetsFor(bundle),
      resolver: {
        resolve(specifier) {
          return specifier;
        },
        async read(file) {
          if (file === bundle.id) {
            return entryContents;
          }
          let asset = assetsByPlaceholder.get(file);
          if (!asset) {
            return '';
          }
          let [code, assetMap] = nullthrows(outputs.get(asset));
          if (assetMap) {
            let sm = await assetMap.stringify({format: 'inline'});
            invariant(typeof sm === 'string');
            code += `\n/*# sourceMappingURL=${sm} */`;
          }
          return code;
        },
      },
    });

    let contents = res.code.toString();
    if (res.map) {
      let vlqMap = JSON.parse(res.map.toString());
      map.addVLQMap(vlqMap);
      let reference = await getSourceMapReference(map);
      if (reference != null) {
        contents += '/*# sourceMappingURL=' + reference + ' */\n';
      }
    }

    if (hoistedImports.length > 0) {
      let lineOffset = 0;
      let hoistedCode = '';
      for (let url of hoistedImports) {
        hoistedCode += `@import "${url}";\n`;
        lineOffset++;
      }
      if (bundle.env.sourceMap) {
        map.offsetLines(1, lineOffset);
      }
      contents = hoistedCode + contents;
    }
    return replaceReferences(
      bundle,
      bundleGraph,
      contents,
      map,
      getInlineBundleContents,
    );
  },
});

function replaceReferences(
  bundle,
  bundleGraph,
  contents,
  map,
  getInlineBundleContents,
) {
  ({contents, map} = replaceURLReferences({
    bundle,
    bundleGraph,
    contents,
    map,
    getReplacement: escapeString,
  }));
  return replaceInlineReferences({
    bundle,
    bundleGraph,
    contents,
    getInlineBundleContents,
    getInlineReplacement: (dep, inlineType, contents) => ({
      from: getSpecifier(dep),
      to: escapeString(contents),
    }),
    map,
  });
}

function getSpecifier(dep) {
  if (typeof dep.meta.placeholder === 'string') {
    return dep.meta.placeholder;
  }
  return dep.id;
}

function escapeString(contents) {
  return contents.replace(/(["\\])/g, '\\$1');
}

async function processCSSModule(options, logger, bundleGraph, bundle, asset) {
  let postcss = await options.packageManager.require(
    'postcss',
    options.projectRoot + '/index',
    {
      range: '^8.4.5',
      saveDev: true,
      shouldAutoInstall: options.shouldAutoInstall,
    },
  );
  let ast = postcss.fromJSON(nullthrows((await asset.getAST())?.program));
  let usedSymbols = bundleGraph.getUsedSymbols(asset);
  if (usedSymbols != null) {
    let localSymbols = new Set(
      [...asset.symbols].map(([, {local}]) => `.${local}`),
    );
    let defaultImport = null;
    if (usedSymbols.has('default')) {
      let incoming = bundleGraph.getIncomingDependencies(asset);
      defaultImport = incoming.find(d => d.symbols.hasExportSymbol('default'));
      if (defaultImport) {
        let loc = defaultImport.symbols.get('default')?.loc;
        logger.warn({
          message:
            'CSS modules cannot be tree shaken when imported with a default specifier',
          ...(loc && {
            codeFrames: [
              {
                filePath: nullthrows(loc.filePath ?? defaultImport.sourcePath),
                codeHighlights: [convertSourceLocationToHighlight(loc)],
              },
            ],
          }),
          hints: [
            `Instead do: import * as style from "${defaultImport.specifier}";`,
          ],
          documentationURL: 'https://parceljs.org/languages/css/#tree-shaking',
        });
      }
    }
    if (!defaultImport && !usedSymbols.has('*')) {
      let usedLocalSymbols = new Set(
        [...usedSymbols].map(
          exportSymbol => `.${nullthrows(asset.symbols.get(exportSymbol)).local}`,
        ),
      );
      ast.walkRules(rule => {
        if (
          localSymbols.has(rule.selector) &&
          !usedLocalSymbols.has(rule.selector)
        ) {
          rule.remove();
        }
      });
    }
  }
  let {content, map} = await postcss().process(ast, {
    from: undefined,
    to: options.projectRoot + '/index',
    map: {
      annotation: false,
      inline: false,
    },
    stringifier: postcss.stringify,
  });
  let sourceMap;
  if (bundle.env.sourceMap && map != null) {
    sourceMap = new SourceMap(options.projectRoot);
    sourceMap.addVLQMap(map.toJSON());
  }
  return [asset, content, sourceMap];
}

function escapeDashedIdent(name) {
  let res = '';
  for (let c of name) {
    let code = c.codePointAt(0);
    if (code === 0) {
      res += '\ufffd';
    } else if (
      (code >= 0x1 && code <= 0x1f) ||
      code === 0x7f
    ) {
      res += '\\' + code.toString(16) + ' ';
    } else if (
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      code === 95 ||
      code === 45 ||
      code & 128
    ) {
      res += c;
    } else {
      res += '\\' + c;
    }
  }
  return res;
}
