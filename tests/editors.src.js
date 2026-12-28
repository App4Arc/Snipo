import { createEditor } from 'lexical'; import { registerPlainText } from '@lexical/plain-text';
import { EditorState } from 'prosemirror-state'; import { EditorView } from 'prosemirror-view'; import { schema } from 'prosemirror-schema-basic'; import { keymap } from 'prosemirror-keymap'; import { baseKeymap } from 'prosemirror-commands';
import Quill from 'quill';
const lx = createEditor({ onError: (e) => { throw e; } }); lx.setRootElement(document.getElementById('lexical')); registerPlainText(lx);
new EditorView(document.getElementById('pmhost'), { state: EditorState.create({ schema, plugins: [keymap(baseKeymap)] }) }).dom.id = 'pm';
const q = new Quill('#quillhost'); q.root.id = 'quill';
window.model = { pm: () => document.getElementById('pm').innerText };
