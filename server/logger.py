"""
Server logger configuration module.
"""

import logging
import sys
import os

def setup_logger():
    """Setup and configure the server logger."""
    # Create logs directory if it doesn't exist
    from server.config import BASE_DIR
    log_dir = os.path.join(BASE_DIR, 'logs')
    os.makedirs(log_dir, exist_ok=True)
    
    # Configure logging
    logging.basicConfig(
        level=logging.INFO,
        format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
        handlers=[
            logging.FileHandler(os.path.join(log_dir, 'server.log'), encoding='utf-8'),
            logging.StreamHandler(sys.stdout)
        ]
    )
    
    return logging.getLogger(__name__)