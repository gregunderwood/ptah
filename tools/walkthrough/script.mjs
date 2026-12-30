const DEFAULT_WAIT_MILLISECONDS = 30_000;

// zoom: true moves the picture in on what the step acts on, and a locator on that part instead.
export function scene(title, description, steps, options = {}) {
  steps.forEach((step, index) =>
    requireSomethingToZoomOn(step, steps[index + 1]),
  );
  return { title, description, steps, isFast: options.fast ?? false };
}

function requireSomethingToZoomOn(step, nextStep) {
  const isZoomingOnNextStep = step.verb === 'caption' && step.zoom === true;
  if (!isZoomingOnNextStep || nextStep?.target || nextStep?.field) return;
  throw new Error(
    `the caption "${step.text}" zooms on what the step after it acts on, and there is none: give zoom a locator`,
  );
}

function describeZoom(options) {
  return options.zoom ? { zoom: options.zoom } : {};
}

export function caption(text, options = {}) {
  return { verb: 'caption', text, ...describeZoom(options) };
}

// A click that navigates says so, since the router changes the URL a moment after the click.
export function click(target, options = {}) {
  return {
    verb: 'click',
    target,
    isNavigating: options.navigates ?? false,
    ...describeZoom(options),
  };
}

export function type(target, text, options = {}) {
  return { verb: 'type', target, text, ...describeZoom(options) };
}

// A select in the open dialog, found by its label through the walkthrough's page parts.
export function choose(field, option, options = {}) {
  return { verb: 'choose', field, option, ...describeZoom(options) };
}

export function waitFor(target, text, options = {}) {
  return {
    verb: 'waitFor',
    target,
    text,
    isTimelapse: options.timelapse ?? false,
    timeoutMilliseconds:
      options.timeoutMilliseconds ?? DEFAULT_WAIT_MILLISECONDS,
    ...describeZoom(options),
  };
}

export function emphasis(target, options = {}) {
  return { verb: 'emphasis', target, ...describeZoom(options) };
}
