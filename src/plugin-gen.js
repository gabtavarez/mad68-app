'use strict';
// Gera o plugin de dispositivo do SignalRGB para o MAD68 Pro, usando o mapa de teclas atual.
const {L}=require('./layout.js');
const NOMES={Escape:'Esc',Minus:'-',Equal:'=',Backspace:'Backspace',Insert:'Insert',Tab:'Tab',BracketLeft:'[',BracketRight:']',Backslash:'\\',Delete:'Del',CapsLock:'Caps Lock',Semicolon:';',Quote:"'",Enter:'Enter',PageUp:'Page Up',ShiftLeft:'Left Shift',Comma:',',Period:'.',Slash:'/',ShiftRight:'Right Shift',ArrowUp:'Up Arrow',PageDown:'Page Down',ControlLeft:'Left Ctrl',MetaLeft:'Left Win',AltLeft:'Left Alt',Space:'Space',AltRight:'Right Alt',Fn:'Fn',ControlRight:'Right Ctrl',ArrowLeft:'Left Arrow',ArrowDown:'Down Arrow',ArrowRight:'Right Arrow'};
const nome=k=>NOMES[k]||k.replace(/^Key|^Digit/,'');
module.exports=function gerar(pos,hid){
  const codes=[];L.split('\n').forEach(r=>r.split(' ').forEach(k=>{if(k!=='.')codes.push(k)}));
  const names=[],positions=[];
  codes.forEach(k=>{const p=pos[k];if(p){names.push(nome(k));positions.push([p[0],p[1]])}});
  const up=hid&&hid.usagePage!=null?'0x'+hid.usagePage.toString(16).toUpperCase():null;
  const us=hid&&hid.usage!=null?'0x'+hid.usage.toString(16).toUpperCase():null;
  const itf=hid&&hid.interface!=null&&hid.interface>=0?String(hid.interface):null;
  const valida=up
    ?`return endpoint.usage_page === ${up}`+(us?` && endpoint.usage === ${us}`:'')+(itf?` && endpoint.interface === ${itf}`:'')+';'
    :'return endpoint.usage_page >= 0xFF00; // palpite: rode o serviço uma vez para detectar a interface certa';
  return `// MadLions MAD68 Pro - plugin de dispositivo para o SignalRGB
// Gerado pelo serviço MAD68. Interface HID ${up?'detectada pelo serviço':'NÃO detectada ainda (usando palpite)'}.
// Se o teclado não aparecer no SignalRGB, ajuste a função Validate abaixo.

export function Name() { return "MadLions MAD68 Pro"; }
export function VendorId() { return 0x373B; }
export function ProductId() { return 0x10D7; }
export function Publisher() { return "MAD68 Servico"; }
export function Size() { return [16, 5]; }
export function DefaultPosition() { return [10, 100]; }
export function DefaultScale() { return 8.0; }
export function ConflictingProcesses() { return ["MadLions.exe"]; }
export function ControllableParameters() {
	return [
		{"property":"shutdownColor", "group":"lighting", "label":"Shutdown Color", "min":"0", "max":"360", "type":"color", "default":"#000000"},
		{"property":"LightingMode", "group":"lighting", "label":"Lighting Mode", "type":"combobox", "values":["Canvas", "Forced"], "default":"Canvas"},
		{"property":"forcedColor", "group":"lighting", "label":"Forced Color", "min":"0", "max":"360", "type":"color", "default":"#009bde"},
	];
}

const vLedNames = ${JSON.stringify(names)};
const vLedPositions = ${JSON.stringify(positions)};
export function LedNames() { return vLedNames; }
export function LedPositions() { return vLedPositions; }

export function Validate(endpoint) {
	${valida}
}

const COLS = 16, ROWS = 5;
const lastPackets = new Array(ROWS * 2).fill("");
const hasLed = new Array(COLS * ROWS).fill(false);
vLedPositions.forEach(function (p) { hasLed[p[1] * COLS + p[0]] = true; });

function hexToRgb(hex) {
	const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
	return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0];
}

function send(bytes) {
	// O teclado usa report ID 0: o primeiro byte é 0x00 e o relatório tem 32 bytes (33 no total).
	const packet = [0x00].concat(bytes);
	device.write(packet, 33);
}

export function Initialize() {
	lastPackets.fill("");
	send([0x02, 0x96, 0x00]);
	send([0x07, 0x41, 0x01, 0x00, 0xFF, 0x00, 0x00, 0x00, 0xC8]); // modo personalizado
}

function sendColors(shutdown) {
	let n = 0;
	for (let row = 0; row < ROWS; row++) {
		for (let half = 0; half < 2; half++) {
			const start = half * 8;
			const bytes = [0x07, 0x42, row, start, 0x08];
			for (let i = 0; i < 8; i++) {
				const x = start + i;
				let c = [0, 0, 0];
				if (hasLed[row * COLS + x]) {
					if (shutdown) c = hexToRgb(shutdownColor);
					else if (LightingMode === "Forced") c = hexToRgb(forcedColor);
					else c = device.color(x, row);
				}
				bytes.push(c[0], c[1], c[2]);
			}
			const key = bytes.join(",");
			if (key !== lastPackets[n]) {
				send(bytes);
				lastPackets[n] = key;
			}
			n++;
		}
	}
}

export function Render() { sendColors(false); }
export function Shutdown() { sendColors(true); }
`;
};
