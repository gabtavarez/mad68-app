'use strict';
// Layout do MAD68 Pro (68 teclas) na grade 5x16 do firmware.
// Cada token é o KeyboardEvent.code da tecla; "." é posição sem tecla.
const L=`Escape Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal Backspace Insert
Tab KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft BracketRight Backslash Delete
CapsLock KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote Enter . PageUp
ShiftLeft . KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash ShiftRight ArrowUp PageDown
ControlLeft MetaLeft AltLeft . . . Space . . AltRight Fn ControlRight ArrowLeft ArrowDown ArrowRight`;
const POS0={};
L.split('\n').forEach((r,y)=>r.split(' ').forEach((k,x)=>{if(k!=='.')POS0[k]=[x,y]}));
module.exports={L,POS0};
