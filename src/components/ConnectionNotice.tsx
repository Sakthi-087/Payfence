import {WifiOff} from 'lucide-react';

export function ConnectionNotice({details}:{details:string}){
 return <div className="connection-notice" role="status"><WifiOff size={20} aria-hidden="true"/><div><strong>You're offline</strong><p>{details}</p></div></div>;
}
