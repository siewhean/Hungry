import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
const project = readFileSync('ios/Hungry.xcodeproj/project.pbxproj','utf8');
const phase = project.slice(project.indexOf('00DD1BFF1BD5951E006B06BC /* Bundle React Native code and images */ ='));
const literal = phase.match(/shellScript = ("(?:\\.|[^"\\])*");/)[1];
const script = JSON.parse(literal);
for (const [name,configuration,disabled,expected] of [
  ['local Release upload-disabled (1)','Release','1','native\n'],
  ['local Release upload-disabled (true)','Release','true','native\n'],
  ['normal Release keeps Sentry integration','Release','','sentry\nnative\n'],
  ['Debug keeps the direct bundle path','Debug','','native\n'],
]) test(name+' works under a checkout path containing spaces',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hungry bundle phase '));
  try {
    mkdirSync(join(dir,'Pods'));
    const node=join(dir,'node stub'),rn=join(dir,'react native.sh'),sentry=join(dir,'sentry wrapper.sh'),log=join(dir,'calls.log'),phaseFile=join(dir,'phase.sh');
    writeFileSync(node,'#!/bin/sh\ncase "$*" in *"@sentry/react-native"*) printf "%s" "$TEST_SENTRY_SCRIPT";; *) printf "%s" "$TEST_NATIVE_SCRIPT";; esac\n',{mode:0o755});
    writeFileSync(rn,'#!/bin/sh\nprintf "native\\n" >> "$TEST_BUNDLE_LOG"\n');
    writeFileSync(sentry,'#!/bin/sh\nprintf "sentry\\n" >> "$TEST_BUNDLE_LOG"\n/bin/sh "$1"\n');
    writeFileSync(phaseFile,script);
    execFileSync('/bin/sh',['-n',phaseFile]);
    execFileSync('/bin/sh',[phaseFile],{cwd:dir,env:{...process.env,NODE_BINARY:node,PODS_ROOT:join(dir,'Pods'),PROJECT_DIR:dir,CONFIGURATION:configuration,PLATFORM_NAME:'iphoneos',SENTRY_DISABLE_AUTO_UPLOAD:disabled,TEST_NATIVE_SCRIPT:rn,TEST_SENTRY_SCRIPT:sentry,TEST_BUNDLE_LOG:log}});
    assert.equal(readFileSync(log,'utf8'),expected);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
