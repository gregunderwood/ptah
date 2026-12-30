// Loaded with node --import into a project's own command, so its scripts can import ptah's modules from the per-machine install.
import * as nodeModule from 'node:module';
import { resolveImport } from './project-import-resolver.mjs';

// Missing before Node 22.15, where ptah's tools stop before they load this.
nodeModule.registerHooks?.({ resolve: resolveImport });
