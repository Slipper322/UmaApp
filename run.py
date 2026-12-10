import argparse
import uvicorn
import sys
from backend.core.logger import get_logger
from backend.core.config import settings

logger = get_logger(__name__)

def main():
    try:
        parser = argparse.ArgumentParser(description="Uma Analytics Server")
        parser.add_argument('--env', choices=['dev', 'prod'], default='dev', help='Environment mode')
        parser.add_argument('--host', default=settings.HOST, help='Host IP')
        parser.add_argument('--port', type=int, default=settings.PORT, help='Port')
        args = parser.parse_args()

        settings.set_env(args.env)
        
        logger.info(f"Starting server in {args.env.upper()} mode on {args.host}:{args.port}")
        
        reload_mode = True if args.env == 'dev' else False
        
        uvicorn.run(
            "backend.main:app", 
            host=args.host, 
            port=args.port, 
            reload=reload_mode,
            log_level="info" if args.env == 'dev' else "warning"
        )
    except Exception as e:
        logger.critical(f"Failed to start server: {str(e)}", exc_info=True)
        sys.exit(1)

if __name__ == "__main__":
    main()