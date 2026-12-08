import{$ as e,N as t,_t as n,dt as r,et as i,ft as a,gt as o,j as s,nt as c}from"./BW06A9fn.js";import{t as l}from"./CVEMgd3N.js";import{i as u,n as d,t as f}from"./Cd5KadKb.js";import{t as p}from"./BmzO5QKw.js";import{n as m}from"./BLM9PCUU.js";var h=`import * as s from '@fuzdev/fuz_schema/schema.ts';

const User = s.object({
	name: s.pipe(s.string, s.min_length(1)),
	age: s.optional(s.number),
	role: s.with_default(s.one_of(['user', 'admin']), 'user')
});
type User = s.Infer<typeof User>;
type UserInput = s.InferInput<typeof User>; // what a parse takes: \`role\` may be left out

const result = s.parse(User, input);
if (result.ok) result.value;
else result.issues; // [{kind, expected, received, path, message}]`,g=t(`<!> <!> <!> <p>For now the usage docs are in the <a href="https://github.com/fuzdev/fuz_schema#readme">README</a>. This site has the <!> and the generated <!> reference.</p>`,1),_=t(`<section><p>fuz_schema is a schema validation library for TypeScript and JS. It takes <a href="https://valibot.dev/">Valibot</a>'s approach, with a tree-shakeable function per
			schema and <code>pipe</code> for refinement, and pushes it further on bundle size, startup,
			memory, and speed, with simpler internals. It's pre-1.0: its API still changes, in minor
			releases, and the README's <a href="https://github.com/fuzdev/fuz_schema#status">Status</a> lists what it lacks. Feedback is welcome in the <a href="https://github.com/fuzdev/fuz_schema/issues">issues</a> and <a href="https://github.com/fuzdev/fuz_schema/discussions">discussions</a>.</p></section> <!>`,1);function v(t,v){a(v,!0);let y=m(`introduction`);u(t,{get tome(){return y},children:(t,r)=>{var a=_(),u=c(i(a),2);d(u,{children:(t,r)=>{var a=g(),u=i(a);f(u,{text:`Usage`});var d=c(u,2);l(d,{lang:null,content:`npm i @fuzdev/fuz_schema`});var m=c(d,2);l(m,{lang:`ts`,get content(){return h}});var _=c(m,2),v=c(e(_),3);p(v,{slug:`benchmarks`});var y=c(v,2);p(y,{slug:`api`}),o(),n(_),s(t,a)},$$slots:{default:!0}}),s(t,a)},$$slots:{default:!0}}),r()}export{v as t};