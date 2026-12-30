import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  describeAgents,
  listShippedAgents,
  nameAgents,
} from './plan-agents.mjs';

const AGENTS_FOLDER = new URL('../../plugins/ptah/agents/', import.meta.url);
const REVIEWER_TOOLS = 'Read, Grep, Glob, Bash, Skill, WebFetch';
const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/;

function readFixturePlan(fileName) {
  const planUrl = new URL(
    `../../fixture/showcase/${fileName}`,
    import.meta.url,
  );
  return JSON.parse(readFileSync(planUrl, 'utf8'));
}

function readAgentFile(fileName) {
  const text = readFileSync(new URL(fileName, AGENTS_FOLDER), 'utf8');
  const frontmatter = FRONTMATTER.exec(text)[1];
  return {
    name: /^name: (.*)$/m.exec(frontmatter)[1],
    model: /^model: (.*)$/m.exec(frontmatter)[1],
    tools: /^tools: (.*)$/m.exec(frontmatter)?.[1],
    instructions: text.replace(FRONTMATTER, ''),
  };
}

describe('nameAgents', () => {
  it('starts every round of a plan with no first reviewer on the same agent', () => {
    assert.deepEqual(nameAgents(readFixturePlan('plan.json')), {
      builder: 'ptah:builder-opus',
      designCheck: null,
      reviewRounds: Array(3).fill('ptah:reviewer-sonnet'),
    });
  });

  it('gives a large issue its design check and round 1 on the first reviewer', () => {
    assert.deepEqual(nameAgents(readFixturePlan('large-plan.json')), {
      builder: 'ptah:builder-opus',
      designCheck: 'ptah:reviewer-fable',
      reviewRounds: [
        'ptah:reviewer-fable',
        'ptah:reviewer-opus',
        'ptah:reviewer-opus',
      ],
    });
  });

  it('names two rounds for a docs-only plan', () => {
    assert.equal(
      describeAgents(readFixturePlan('docs-only-plan.json')),
      [
        'builder: ptah:builder-sonnet',
        'review round 1: ptah:reviewer-sonnet',
        'review round 2: ptah:reviewer-sonnet',
      ].join('\n'),
    );
  });
});

describe('the agents the plugin ships', () => {
  const agentFiles = readdirSync(AGENTS_FOLDER);

  it('are exactly the ones a plan can name, each on its own model', () => {
    const shippedAgents = agentFiles.map((fileName) => {
      const { name, model } = readAgentFile(fileName);
      assert.equal(fileName, `${name}.md`);
      return `${name} on ${model}`;
    });
    const nameableAgents = listShippedAgents().map(
      ({ name, model }) => `${name} on ${model}`,
    );
    assert.deepEqual(shippedAgents.sort(), nameableAgents.sort());
  });

  it('follow the same instructions in one role, whatever the model', () => {
    for (const role of ['builder', 'reviewer']) {
      const instructions = agentFiles
        .filter((fileName) => fileName.startsWith(`${role}-`))
        .map((fileName) => readAgentFile(fileName).instructions);
      assert.equal(new Set(instructions).size, 1);
    }
  });

  it('read the shared rules, then the project’s own and its safety doc', () => {
    for (const fileName of agentFiles) {
      assert.match(
        readAgentFile(fileName).instructions,
        /^\nFirst read[^#]*`\$\{CLAUDE_PLUGIN_ROOT\}\/rules\.md`[^#]*AGENTS\.md or CLAUDE\.md[^#]*`safety\.doc`[^#]*stricter, never looser/,
      );
    }
  });

  it('give a reviewer only the tools it needs, so none that starts agents or reaches a connected service', () => {
    for (const fileName of agentFiles) {
      const expectedTools = fileName.startsWith('reviewer-')
        ? REVIEWER_TOOLS
        : undefined;
      assert.equal(readAgentFile(fileName).tools, expectedTools);
    }
  });
});
