// Fixed trusted inventory handler. No artifact imports or caller-controlled arguments.
import { observe } from './inventory.mjs'
if(process.argv.length!==2){process.exitCode=2}else{
  try{console.log(JSON.stringify(await observe()))}
  catch{process.exitCode=2}
}
