import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function filesBelow(path: string): string[] {
  const absolute = join(ROOT, path);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute).flatMap((entry) => {
    const child = join(absolute, entry);
    const childRelative = relative(ROOT, child).split(sep).join("/");
    return statSync(child).isDirectory() ? filesBelow(childRelative) : [childRelative];
  });
}

/** Static analysis only. Never import or execute a page module in the validator. */
function parse(file: string, source: string): ts.SourceFile {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const diagnostics = (ast as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics;
  assert.equal(diagnostics?.length ?? 0, 0, `${file} has syntax errors`);
  return ast;
}

function unwrap(expression: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) ||
    ts.isSatisfiesExpression(expression) || ts.isTypeAssertionExpression(expression)) {
    expression = expression.expression;
  }
  return expression;
}

function constInitializer(ast: ts.SourceFile, name: string, exported = false): ts.Expression {
  const declarations = ast.statements.flatMap((statement) => {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) return [];
    if (exported && !statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return [];
    return statement.declarationList.declarations.filter((declaration) =>
      ts.isIdentifier(declaration.name) && declaration.name.text === name);
  });
  assert.equal(declarations.length, 1, `${ast.fileName}: expected one ${exported ? "exported " : ""}const ${name}`);
  const initializer = declarations[0].initializer;
  assert(initializer, `${ast.fileName}: missing initializer for ${name}`);
  return unwrap(initializer);
}

/** For these small, explicit metadata objects, fail closed on ambiguous spreads or computed keys. */
function property(object: ts.Expression, name: string, label: string): ts.Expression {
  const expression = unwrap(object);
  assert(ts.isObjectLiteralExpression(expression), `${label}: expected an object literal`);
  const found: ts.Expression[] = [];
  for (const prop of expression.properties) {
    assert(!ts.isSpreadAssignment(prop) && prop.name && !ts.isComputedPropertyName(prop.name),
      `${label}: unsupported spread or computed property`);
    const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : undefined;
    if (key !== name) continue;
    assert(ts.isPropertyAssignment(prop), `${label}: unsupported ${name} declaration`);
    found.push(unwrap(prop.initializer));
  }
  assert.equal(found.length, 1, `${label}: expected exactly one ${name}`);
  return found[0];
}

/** Literal or top-level local const string only. Unknown or dynamic values must be reviewed. */
function staticString(ast: ts.SourceFile, expression: ts.Expression, seen = new Set<string>()): string {
  const value = unwrap(expression);
  if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) return value.text;
  if (ts.isIdentifier(value)) {
    assert(!seen.has(value.text), `${ast.fileName}: cyclic static string ${value.text}`);
    seen.add(value.text);
    return staticString(ast, constInitializer(ast, value.text), seen);
  }
  assert.fail(`${ast.fileName}: expected a statically declared string`);
}

function isNamedImport(ast: ts.SourceFile, name: string, moduleName: string): boolean {
  return ast.statements.some((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.moduleSpecifier.text !== moduleName || !statement.importClause || statement.importClause.isTypeOnly) return false;
    const bindings = statement.importClause.namedBindings;
    return !!bindings && ts.isNamedImports(bindings) && bindings.elements.some((element) =>
      !element.isTypeOnly && element.name.text === name && (!element.propertyName || element.propertyName.text === name));
  });
}

function callArgument(expression: ts.Expression, name: string, label: string): ts.Expression {
  const value = unwrap(expression);
  assert(ts.isCallExpression(value) && ts.isIdentifier(value.expression) &&
    value.expression.text === name && value.arguments.length === 1, `${label}: expected ${name}(value)`);
  return value.arguments[0];
}

function routePath(value: string, label: string): string {
  assert(/^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/.test(value), `${label}: unsupported public route ${value}`);
  return value;
}

function registryPaths(site: ts.SourceFile): string[] {
  const initializer = constInitializer(site, "PUBLIC_ROUTES", true);
  assert(ts.isArrayLiteralExpression(initializer), "PUBLIC_ROUTES must be an explicit array");
  return initializer.elements.map((element) => routePath(staticString(site, property(element, "path", "PUBLIC_ROUTES entry")), "PUBLIC_ROUTES"));
}

function sitemapExtras(sitemap: ts.SourceFile): string[] {
  assert(isNamedImport(sitemap, "PUBLIC_ROUTES", "@/lib/seo/site") &&
    isNamedImport(sitemap, "absoluteUrl", "@/lib/seo/site"), "Sitemap must import the canonical registry and URL helper");
  const functions = sitemap.statements.filter((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === "sitemap" &&
    !!statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword));
  assert.equal(functions.length, 1, "Expected one default sitemap function");
  const body = functions[0].body;
  assert(body && body.statements.length === 1, "Sitemap must return the explicit route array");
  const returnStatement = body.statements[0];
  assert(ts.isReturnStatement(returnStatement) && returnStatement.expression, "Sitemap must return the explicit route array");
  const returned = unwrap(returnStatement.expression);
  assert(ts.isArrayLiteralExpression(returned), "Sitemap must return an explicit array");

  let spreads = 0;
  const extras: string[] = [];
  for (const element of returned.elements) {
    if (!ts.isSpreadElement(element)) {
      extras.push(routePath(staticString(sitemap, callArgument(property(element, "url", "Sitemap entry"), "absoluteUrl", "Sitemap entry")), "Sitemap entry"));
      continue;
    }
    spreads += 1;
    const mapping = unwrap(element.expression);
    assert(ts.isCallExpression(mapping) && ts.isPropertyAccessExpression(mapping.expression) &&
      ts.isIdentifier(mapping.expression.expression) && mapping.expression.expression.text === "PUBLIC_ROUTES" &&
      mapping.expression.name.text === "map" && mapping.arguments.length === 1, "Sitemap must map PUBLIC_ROUTES without filtering");
    const mapper = unwrap(mapping.arguments[0]);
    assert(ts.isArrowFunction(mapper) && mapper.parameters.length === 1 && ts.isIdentifier(mapper.parameters[0].name) &&
      !ts.isBlock(mapper.body), "Sitemap must map each registry route directly");
    const mappedPath = unwrap(callArgument(property(mapper.body, "url", "Sitemap registry map"), "absoluteUrl", "Sitemap registry map"));
    assert(ts.isPropertyAccessExpression(mappedPath) && ts.isIdentifier(mappedPath.expression) &&
      mappedPath.expression.text === mapper.parameters[0].name.text && mappedPath.name.text === "path",
      "Sitemap registry map must use absoluteUrl(route.path)");
  }
  assert.equal(spreads, 1, "Sitemap must contain exactly one canonical registry map");
  return extras;
}

function sitemapPaths(registry: readonly string[], extras: readonly string[]): Set<string> {
  const paths = [...registry, ...extras];
  assert.equal(new Set(paths).size, paths.length, "Duplicate route in PUBLIC_ROUTES or sitemap extras");
  return new Set(paths);
}

function pageRoute(file: string): string {
  const match = /^app\/\(public\)(\/.*)?\/page\.tsx$/.exec(file);
  assert(match, `Unexpected public page path: ${file}`);
  return routePath(match[1] || "/", file);
}

function assertPageCoverage(paths: Set<string>, files: readonly string[]): void {
  const pagePaths = files.map(pageRoute);
  assert.equal(new Set(pagePaths).size, pagePaths.length, "Duplicate public page routes");
  assert.deepEqual([...pagePaths].sort(), [...paths].sort(),
    "Public page files must match the sitemap; any deliberate non-indexable page needs explicit scope review");
}

function validateMetadata(file: string, source: string, registry: Set<string>): "helper" | "custom" {
  const ast = parse(file, source);
  const expected = pageRoute(file);
  const metadata = constInitializer(ast, "metadata", true);
  if (ts.isCallExpression(metadata)) {
    assert(isNamedImport(ast, "createPublicMetadata", "@/lib/seo/site"), `${file}: metadata helper must be imported from the canonical module`);
    const actual = staticString(ast, callArgument(metadata, "createPublicMetadata", file));
    assert.equal(actual, expected, `${file}: metadata helper route does not match the page`);
    assert(registry.has(actual), `${file}: metadata helper is only for PUBLIC_ROUTES`);
    return "helper";
  }
  const actual = staticString(ast, property(property(metadata, "alternates", file), "canonical", file));
  assert(actual === expected || actual === `https://rythm-os.com${expected}`, `${file}: canonical must match ${expected}`);
  // Preserve the existing structured-data requirement for the original custom landing page.
  if (expected === "/ai-company-operating-system") {
    assert(source.includes('type="application/ld+json"'), `${file}: custom SEO page is missing structured data`);
  }
  return "custom";
}

function regressionTests(): void {
  const registry = new Set(["/example"]);
  const file = "app/(public)/example/page.tsx";
  const helperImport = 'import { createPublicMetadata } from "@/lib/seo/site";';
  assert.equal(validateMetadata(file, helperImport + 'export const metadata = createPublicMetadata("/example");', registry), "helper");
  assert.equal(validateMetadata(file, 'export const metadata = {alternates: {canonical: "/example"}};', registry), "custom");
  assert.equal(validateMetadata(file, 'const path = "/example"; export const metadata = {alternates: {canonical: path}};', registry), "custom");
  assert.equal(validateMetadata(file, 'export const metadata = {alternates: {canonical: "https://rythm-os.com/example"}};', registry), "custom");
  assert.throws(() => validateMetadata(file, helperImport + 'export const metadata = createPublicMetadata("/wrong");', registry), /does not match/);
  assert.throws(() => validateMetadata(file, helperImport + 'export const metadata = createPublicMetadata("/example");', new Set()), /only for PUBLIC_ROUTES/);
  assert.throws(() => validateMetadata(file, 'export const metadata = {alternates: {canonical: "/wrong"}};', registry), /canonical must match/);
  assert.throws(() => validateMetadata(file, 'export const metadata = {alternates: {canonical: "https://wrong.example/example"}};', registry), /canonical must match/);
  assert.throws(() => validateMetadata(file, 'export const metadata = {alternates: {canonical: path}}; let path = "/example";', registry), /expected one const path/);
  assert.throws(() => validateMetadata(file, '/* export const metadata = {alternates: {canonical: "/example"}}; */', registry), /expected one exported const metadata/);
  assert.throws(() => validateMetadata(file, 'export const metadata = {alternates: {canonical: "/example", ...other}};', registry), /unsupported spread/);
  assert.throws(() => validateMetadata(file, 'export const metadata = {alternates: {canonical: "/example", canonical: "/wrong"}};', registry), /exactly one canonical/);
  assert.throws(() => validateMetadata(file, 'export const metadata = {title: "Missing canonical"};', registry), /exactly one alternates/);
  assert.throws(() => validateMetadata(file, 'export const metadata = createPublicMetadata("/example");', registry), /must be imported/);
  assert.throws(() => sitemapPaths(["/example"], ["/example"]), /Duplicate route/);
  assert.throws(() => assertPageCoverage(new Set(["/example"]), []), /must match the sitemap/);
  assert.throws(() => assertPageCoverage(new Set(), [file]), /must match the sitemap/);
  assertPageCoverage(new Set(["/example"]), [file]);
  const canonicalSite = parse("site.ts", 'export const PUBLIC_ROUTES = [{path: "/example"}];');
  assert.deepEqual(registryPaths(canonicalSite), ["/example"]);
  const imports = 'import { PUBLIC_ROUTES, absoluteUrl } from "@/lib/seo/site";';
  const sitemap = (body: string) => parse("sitemap.ts", imports + 'export default function sitemap() { return ' + body + '; }');
  const map = '...PUBLIC_ROUTES.map(route => ({url: absoluteUrl(route.path)}))';
  assert.deepEqual(sitemapExtras(sitemap('[' + map + ', {url: absoluteUrl("/extra")}]')), ["/extra"]);
  assert.throws(() => sitemapExtras(sitemap('[' + map + ', ' + map + ']')), /exactly one/);
  assert.throws(() => sitemapExtras(sitemap('[...PUBLIC_ROUTES.filter(Boolean).map(route => ({url: absoluteUrl(route.path)}))]')), /without filtering/);
  assert.throws(() => sitemapExtras(sitemap('[...PUBLIC_ROUTES.map(route => ({url: absoluteUrl("/wrong")}))]')), /must use absoluteUrl\(route.path\)/);
  assert.throws(() => sitemapExtras(sitemap('[' + map + ', {url: absoluteUrl(unknown)}]')), /expected one const unknown/);
  console.log("SEO static route and metadata regression fixtures passed (24 assertions).");
}

regressionTests();

const requiredPublicRoutes = [
  "/",
  "/about",
  "/ai-workforce",
  "/ai-agents-for-business",
  "/how-it-works",
  "/product",
  "/product/ai-agents",
  "/product/integrations",
  "/product-architecture",
  "/use-cases",
  "/use-cases/startups",
  "/use-cases/agencies",
  "/use-cases/software-companies",
  "/faq",
  "/docs",
  "/glossary",
  "/compare",
  "/compare/lindy",
  "/compare/relevance-ai",
  "/compare/crewai",
  "/compare/microsoft-copilot-studio",
  "/pricing",
  "/enterprise",
  "/trust",
  "/security",
] as const;

const siteSource = read("lib/seo/site.ts");
const sitemapSource = read("app/sitemap.ts");
const routePaths = registryPaths(parse("lib/seo/site.ts", siteSource));
const registry = new Set(routePaths);
const extras = sitemapExtras(parse("app/sitemap.ts", sitemapSource));
const expectedRoutes = sitemapPaths(routePaths, extras);
for (const path of requiredPublicRoutes) {
  assert(registry.has(path), `PUBLIC_ROUTES is missing ${path}`);
}

const publicPageFiles = filesBelow("app/(public)").filter((file) => file.endsWith("/page.tsx"));
assertPageCoverage(expectedRoutes, publicPageFiles);
const metadataKinds = { helper: 0, custom: 0 };
for (const file of publicPageFiles) {
  metadataKinds[validateMetadata(file, read(file), registry)] += 1;
}

const runtimeFiles = ["app", "components", "lib", "public"]
  .flatMap(filesBelow)
  .filter((file) => /\.(?:ts|tsx|js|jsx|json|txt)$/.test(file));
const legacyReferences = runtimeFiles.filter((file) => read(file).includes("https://company.rythm-os.com"));
assert.deepEqual(legacyReferences, [], `Legacy canonical host remains in runtime/public files: ${legacyReferences.join(", ")}`);

assert(siteSource.includes('SITE_ORIGIN = "https://rythm-os.com"'), "Canonical SITE_ORIGIN is not the apex domain");
assert(siteSource.includes('title: "Governed AI Workforce Platform | RYTHM Company OS"'), "Homepage category title is missing");
assert(siteSource.includes('"@type": "Organization"'), "Organization schema is missing");
assert(siteSource.includes('"@type": "WebSite"'), "WebSite schema is missing");
assert(siteSource.includes('applicationSubCategory: "Governed AI workforce platform"'), "WebApplication category signal is missing");

const robotsSource = read("app/robots.ts");
for (const crawler of ["Googlebot", "Bingbot", "OAI-SearchBot", "PerplexityBot", "Claude-SearchBot", "GPTBot", "ClaudeBot"]) {
  assert(robotsSource.includes(`"${crawler}"`), `robots policy is missing ${crawler}`);
}
assert(robotsSource.includes("/api/"), "robots policy no longer excludes API routes");
for (const privatePath of ["/agents/", "/integrations/", "/company/", "/meetings/", "/studio/", "/login", "/signup"]) {
  assert(robotsSource.includes(`"${privatePath}"`), `robots policy no longer excludes ${privatePath}`);
}

const redirectSource = read("next.config.ts");
assert(redirectSource.includes('value: "company.rythm-os.com"'), "Legacy company-host redirect is missing");
assert(redirectSource.includes('value: "www.rythm-os.com"'), "WWW-host redirect is missing");
assert(redirectSource.includes('destination: "https://rythm-os.com/:path*"'), "Redirect destination is not canonical");
assert(redirectSource.includes("permanent: true"), "Canonical host redirect is not permanent");

const organizationSchema = read("components/brand/OrganizationStructuredData.tsx");
assert(organizationSchema.includes("ORGANIZATION_GRAPH"), "Homepage Organization schema component is not connected");

const footerSource = read("app/(public)/_components/PublicShell.tsx");
for (const path of ["/ai-workforce", "/ai-agents-for-business", "/how-it-works", "/use-cases", "/docs", "/compare", "/faq", "/glossary"]) {
  assert(footerSource.includes(`"${path}"`), `Footer does not link to ${path}`);
}

const llmsSource = read("public/llms.txt");
for (const path of ["/ai-workforce", "/ai-agents-for-business", "/how-it-works", "/product/integrations", "/compare", "/faq", "/docs"]) {
  assert(llmsSource.includes(`https://rythm-os.com${path}`), `llms.txt is missing ${path}`);
}

assert(existsSync(join(ROOT, "app/(app)/agents/page.tsx")), "Authenticated Agents workspace is missing");
assert(existsSync(join(ROOT, "app/(app)/integrations/page.tsx")), "Authenticated Integrations workspace is missing");
assert(existsSync(join(ROOT, "app/(public)/product/ai-agents/page.tsx")), "Public AI Agent page is missing");
assert(existsSync(join(ROOT, "app/(public)/product/integrations/page.tsx")), "Public Integrations page is missing");

const comparisonSource = read("lib/seo/comparisons.ts");
for (const host of ["lindy.ai", "relevanceai.com", "crewai.com", "microsoft.com"]) {
  assert(comparisonSource.includes(host), `Comparison sources are missing official ${host} links`);
}

const referralObserver = read("app/(public)/_components/PublicReferralObserver.tsx");
for (const host of ["chatgpt.com", "perplexity.ai", "gemini.google.com", "copilot.microsoft.com", "claude.ai"]) {
  assert(referralObserver.includes(host), `AI referral observer is missing ${host}`);
}

console.log(`SEO/GEO/AEO foundation validation passed: ${expectedRoutes.size} sitemap routes, ${metadataKinds.helper} registry-helper pages, ${metadataKinds.custom} custom metadata pages (${requiredPublicRoutes.length} critical routes). Static source only.`);
