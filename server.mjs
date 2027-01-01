import {createApp,settings} from './agent/server.mjs';

const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || '127.0.0.1';
const app = createApp(settings(process.env));
app.listen(port,host,()=>console.log('Pass the Moon listening on port',app.address().port));
