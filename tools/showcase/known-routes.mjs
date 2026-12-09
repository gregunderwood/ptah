import { execSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const DEFAULT_CONTROLLER_SUFFIX = '.controller.ts';
const TYPESCRIPT_FILE_SUFFIX = '.ts';
const DEFAULT_API_PREFIX = '/api';

const ROUTE_PATH_LITERAL = /\bpath:\s*'([^']*)'/g;
const CATCH_ALL_PAGE = '**';
const CONTROLLER_DECORATOR = /@Controller\(\s*([^)]*?)\s*\)/;
const HANDLER_DECORATOR = /@(Get|Post|Put|Patch|Delete)\(\s*([^)]*?)\s*\)/g;
const STRING_CONSTANT = /\bconst\s+([A-Z][A-Z0-9_]*)\s*=\s*'([^']*)'/g;
const QUOTED_ARGUMENT = /^'([^']*)'$/;
const TEMPLATE_ARGUMENT = /^`([^`]*)`$/;
const TEMPLATE_SUBSTITUTION = /\$\{\s*([A-Z][A-Z0-9_]*)\s*\}/g;
const CONSTANT_ARGUMENT = /^[A-Z][A-Z0-9_]*$/;
const ROUTE_PARAMETER = /^:[\w-]+$/;
const ROUTE_WILDCARD = /^\*/;
const LOOKED_UP_VALUE = /^\{[^}]+\}$/;
const NO_ROUTES = { pages: [], apiRoutes: [], unreadableControllers: [] };

// The adapter lists routes, points at route sources to read, or names a command that prints them; every source it names is read.
export function readKnownRoutes(projectRoot, routesConfig) {
  const sources = [
    {
      ...NO_ROUTES,
      pages: routesConfig.pages ?? [],
      apiRoutes: routesConfig.apiRoutes ?? [],
    },
    routesConfig.fromSources
      ? readRoutesFromSources(projectRoot, routesConfig.fromSources)
      : NO_ROUTES,
    routesConfig.discover
      ? runDiscoveryCommand(projectRoot, routesConfig.discover)
      : NO_ROUTES,
  ];
  return {
    pages: sources.flatMap((source) => source.pages),
    apiRoutes: sources.flatMap((source) => source.apiRoutes),
    unreadableControllers: sources.flatMap(
      (source) => source.unreadableControllers ?? [],
    ),
  };
}

export function hasRouteSources(routesConfig) {
  return Boolean(
    routesConfig.fromSources ||
    routesConfig.discover ||
    routesConfig.pages?.length ||
    routesConfig.apiRoutes?.length,
  );
}

function runDiscoveryCommand(projectRoot, command) {
  const printed = execSync(command, {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return { ...NO_ROUTES, ...JSON.parse(printed) };
}

// Angular-style route files and NestJS-style controllers, read from source without building the app.
export function readRoutesFromSources(projectRoot, fromSources) {
  const readSource = (relativePath) =>
    readFileSync(join(projectRoot, relativePath), 'utf8');
  const controllers = fromSources.controllerFolder
    ? readControllers(projectRoot, fromSources)
    : [];
  return {
    pages: (fromSources.pageFiles ?? []).flatMap((pageFile) =>
      extractPagePaths(readSource(pageFile.file)).map((pagePath) =>
        joinPagePath(pageFile.prefix, pagePath),
      ),
    ),
    apiRoutes: controllers.flatMap((controller) => controller.routes ?? []),
    unreadableControllers: controllers
      .filter((controller) => controller.routes === null)
      .map((controller) => controller.file),
  };
}

function readControllers(projectRoot, fromSources) {
  const apiPrefix = fromSources.apiPrefix ?? DEFAULT_API_PREFIX;
  return listControllerFiles(
    join(projectRoot, fromSources.controllerFolder),
    fromSources.controllerSuffix ?? DEFAULT_CONTROLLER_SUFFIX,
  ).map((controllerFile) => ({
    file: relative(projectRoot, controllerFile),
    routes: extractApiRoutes(
      readFileSync(controllerFile, 'utf8'),
      readStringConstantsBeside(controllerFile),
      apiPrefix,
    ),
  }));
}

function joinPagePath(prefix, pagePath) {
  return prefix ? `${prefix}/${pagePath}` : pagePath;
}

export function extractPagePaths(routesSource) {
  return [...routesSource.matchAll(ROUTE_PATH_LITERAL)]
    .map((match) => match[1])
    .filter((pagePath) => pagePath !== '' && pagePath !== CATCH_ALL_PAGE);
}

/** The controller's routes, or null when a decorator's path cannot be read from the source. */
export function extractApiRoutes(
  controllerSource,
  stringConstants = {},
  apiPrefix = DEFAULT_API_PREFIX,
) {
  const controller = CONTROLLER_DECORATOR.exec(controllerSource);
  if (!controller) return null;
  const controllerPath = resolveRouteArgument(controller[1], stringConstants);
  const handlers = [...controllerSource.matchAll(HANDLER_DECORATOR)].map(
    (handler) => ({
      method: handler[1].toUpperCase(),
      handlerPath: resolveRouteArgument(handler[2], stringConstants),
    }),
  );
  const isUnreadable =
    controllerPath === null ||
    handlers.some((handler) => handler.handlerPath === null);
  if (isUnreadable) return null;
  return handlers.map((handler) => ({
    method: handler.method,
    path: joinPath(apiPrefix, controllerPath, handler.handlerPath),
  }));
}

export function extractStringConstants(source) {
  return Object.fromEntries(
    [...source.matchAll(STRING_CONSTANT)].map((match) => [match[1], match[2]]),
  );
}

// A project with several apps names the app whose routes were searched, so a page planned under the wrong app is plain.
export function findUnknownRoutes(plan, knownRoutes, appName = null) {
  const inApp = appName ? ` in the ${appName} app` : '';
  const unreadable = knownRoutes.unreadableControllers.map(
    (file) => `could not read the routes in ${file}, so they are not checked`,
  );
  const unknown = plan.evidence.flatMap((item) => {
    if (item.kind === 'screenshots') {
      return listScreenshotPages(item.details.pages)
        .filter((pagePath) => !isKnownPage(pagePath, knownRoutes.pages))
        .map(
          (pagePath) =>
            `${item.id}: no web route${inApp} matches page "${pagePath}"`,
        );
    }
    if (item.kind === 'api-examples') {
      return item.details.requests
        .filter((request) => !isKnownApiRoute(request, knownRoutes.apiRoutes))
        .map(
          (request) =>
            `${item.id}: no controller${inApp} handles ${request.method} ${request.path}`,
        );
    }
    return [];
  });
  return [...unreadable, ...unknown];
}

function resolveRouteArgument(argument, stringConstants) {
  if (argument === '') return '';
  const quoted = QUOTED_ARGUMENT.exec(argument);
  if (quoted) return quoted[1];
  if (CONSTANT_ARGUMENT.test(argument))
    return stringConstants[argument] ?? null;
  const template = TEMPLATE_ARGUMENT.exec(argument);
  if (!template) return null;
  const names = [...template[1].matchAll(TEMPLATE_SUBSTITUTION)].map(
    (match) => match[1],
  );
  if (!names.every((name) => name in stringConstants)) return null;
  return template[1].replace(
    TEMPLATE_SUBSTITUTION,
    (substitution, name) => stringConstants[name],
  );
}

// A controller's route constants live in its own feature folder, so that is where they are looked up.
function readStringConstantsBeside(controllerFile) {
  const featureDir = dirname(controllerFile);
  return Object.assign(
    {},
    ...readdirSync(featureDir)
      .filter((fileName) => fileName.endsWith(TYPESCRIPT_FILE_SUFFIX))
      .map((fileName) =>
        extractStringConstants(
          readFileSync(join(featureDir, fileName), 'utf8'),
        ),
      ),
  );
}

function listControllerFiles(dir, controllerSuffix) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(controllerSuffix))
    .map((entry) => join(entry.parentPath, entry.name));
}

function listScreenshotPages(pageArguments) {
  return pageArguments.flatMap((pageArgument) => pageArgument.split('='));
}

function isKnownPage(pagePath, knownPages) {
  return knownPages.some((knownPage) =>
    doesPathMatchRoute(pagePath, knownPage),
  );
}

function isKnownApiRoute(request, knownApiRoutes) {
  const pathWithoutQuery = request.path.split('?')[0];
  return knownApiRoutes.some(
    (route) =>
      route.method === request.method &&
      doesPathMatchRoute(pathWithoutQuery, route.path),
  );
}

function doesPathMatchRoute(concretePath, routePath) {
  const concreteSegments = splitSegments(concretePath);
  const routeSegments = splitSegments(routePath);
  const wildcardPosition = routeSegments.findIndex((segment) =>
    ROUTE_WILDCARD.test(segment),
  );
  const hasWildcard = wildcardPosition !== -1;
  const isRightLength = hasWildcard
    ? concreteSegments.length > wildcardPosition
    : concreteSegments.length === routeSegments.length;
  const fixedSegments = hasWildcard
    ? routeSegments.slice(0, wildcardPosition)
    : routeSegments;
  return (
    isRightLength &&
    fixedSegments.every((routeSegment, position) =>
      doesSegmentMatch(concreteSegments[position], routeSegment),
    )
  );
}

function doesSegmentMatch(concreteSegment, routeSegment) {
  if (ROUTE_PARAMETER.test(routeSegment)) return true;
  if (LOOKED_UP_VALUE.test(concreteSegment)) return false;
  return routeSegment === concreteSegment;
}

function splitSegments(path) {
  return path.split('/').filter((segment) => segment !== '');
}

function joinPath(...parts) {
  return '/' + parts.flatMap(splitSegments).join('/');
}
