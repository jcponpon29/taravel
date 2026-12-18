declare module 'npm:*';
declare module 'jsr:*';

declare namespace Deno {
    function serve(
        handler: (req: Request) => Response | Promise<Response>
    ): void;

    const env: {
        get(key: string): string | undefined;
        toObject(): Record<string, string>;
    };
}