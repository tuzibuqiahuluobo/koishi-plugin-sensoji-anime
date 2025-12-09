import { Context, Schema } from 'koishi';
declare module 'koishi' {
    interface Context {
        puppeteer: any;
    }
}
export declare const name = "sensoji-anime";
export declare const inject: string[];
export interface Config {
    backgroundMode: 'static' | 'api';
    backgroundImage: string;
    backgroundApiUrl: string;
    backgroundJsonPath: string;
    backgroundOpacity: number;
    paperBlur: number;
    borderColor: string;
    borderOpacity: number;
    showText: boolean;
}
export declare const Config: Schema<Config>;
export declare function apply(ctx: Context, config: Config): void;
